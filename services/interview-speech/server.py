import base64
import io
import json
import re
import struct
import threading
import wave
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import numpy as np
import sherpa_onnx


SAMPLE_RATE = 16_000
MAX_RECORDING_SECONDS = 60
MODEL_ROOT = Path("/models")
KOKORO = MODEL_ROOT / "kokoro-int8-multi-lang-v1_1"
SENSEVOICE = MODEL_ROOT / "sensevoice"
VOICE_ID = 47
READING_SPEED = {"question": 0.99, "feedback": 0.94, "neutral": 0.97}
TTS_LOCK = threading.Lock()
ASR_LOCK = threading.Lock()


def load_voice():
    config = sherpa_onnx.OfflineTtsConfig(
        model=sherpa_onnx.OfflineTtsModelConfig(
            kokoro=sherpa_onnx.OfflineTtsKokoroModelConfig(
                model=str(KOKORO / "model.int8.onnx"),
                voices=str(KOKORO / "voices.bin"),
                tokens=str(KOKORO / "tokens.txt"),
                data_dir=str(KOKORO / "espeak-ng-data"),
                lexicon=f"{KOKORO / 'lexicon-zh.txt'},{KOKORO / 'lexicon-us-en.txt'}",
                lang="zh",
            ),
            num_threads=2,
            provider="cpu",
        ),
        rule_fsts=",".join(str(KOKORO / name) for name in ("date-zh.fst", "number-zh.fst", "phone-zh.fst")),
        max_num_sentences=1,
        silence_scale=0.32,
    )
    if not config.validate():
        raise RuntimeError("Invalid Kokoro configuration")
    return sherpa_onnx.OfflineTts(config)


def load_recognizer():
    return sherpa_onnx.OfflineRecognizer.from_sense_voice(
        model=str(SENSEVOICE / "model.int8.onnx"),
        tokens=str(SENSEVOICE / "tokens.txt"),
        language="zh",
        use_itn=True,
        num_threads=2,
        sample_rate=SAMPLE_RATE,
        provider="cpu",
    )


def read_pcm_wav(payload):
    try:
        with wave.open(io.BytesIO(payload), "rb") as source:
            frames = source.getnframes()
            if (source.getnchannels(), source.getsampwidth(), source.getframerate()) != (1, 2, SAMPLE_RATE):
                raise ValueError("Unsupported audio format")
            if frames < SAMPLE_RATE // 4 or frames > SAMPLE_RATE * MAX_RECORDING_SECONDS:
                raise ValueError("Recording is out of range")
            pcm = source.readframes(frames)
    except (wave.Error, EOFError, struct.error) as error:
        raise ValueError("Invalid WAV") from error
    if len(pcm) != frames * 2:
        raise ValueError("Incomplete WAV")
    return np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768


def transcribe(payload):
    source = read_pcm_wav(payload)
    if float(np.max(np.abs(source))) < 0.007:
        return {"text": ""}
    stream = RECOGNIZER.create_stream()
    stream.accept_waveform(SAMPLE_RATE, source)
    RECOGNIZER.decode_stream(stream)
    text = re.sub(r"<\|[^|]+\|>", "", stream.result.text).strip()
    return {"text": text}


def speech(payload):
    request = json.loads(payload)
    if not isinstance(request, dict):
        raise ValueError("Invalid speech request")
    text = request.get("text")
    tone = request.get("tone", "neutral")
    if not isinstance(text, str) or not 1 <= len(text.strip()) <= 320 or tone not in READING_SPEED:
        raise ValueError("Invalid speech input")
    generated = VOICE.generate(text.strip(), sid=VOICE_ID, speed=READING_SPEED[tone])
    samples = np.asarray(generated.samples, dtype=np.float32)
    if not samples.size or not np.all(np.isfinite(samples)):
        raise RuntimeError("Empty speech synthesis")
    wav_file = io.BytesIO()
    with wave.open(wav_file, "wb") as output:
        output.setparams((1, 2, generated.sample_rate, 0, "NONE", ""))
        output.writeframes((np.clip(samples, -1, 1) * 32767).astype("<i2").tobytes())

    fps = 25
    chunk_size = generated.sample_rate // fps
    padded = np.pad(samples, (0, -len(samples) % chunk_size)).reshape(-1, chunk_size)
    levels = np.sqrt(np.mean(padded ** 2, axis=1))
    peak = max(0.025, float(np.quantile(levels, 0.90)))
    envelope = []
    last = 0.0
    for level in levels:
        target = np.clip((level - 0.009) / max(0.025, peak - 0.009), 0, 1)
        last = 0.76 * target + 0.24 * last
        envelope.append(round(float(last if last >= 0.09 else 0.0), 2))
    return {"wav": base64.b64encode(wav_file.getvalue()).decode("ascii"), "fps": fps, "values": envelope}


class SpeechHandler(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        return

    def respond(self, status, body):
        payload = json.dumps(body, ensure_ascii=False, separators=(",", ":")).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        try:
            self.wfile.write(payload)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_GET(self):
        if self.path == "/health":
            self.respond(HTTPStatus.OK, {"status": "UP"})
        else:
            self.respond(HTTPStatus.NOT_FOUND, {})

    def do_POST(self):
        if self.path == "/transcribe":
            handle, lock, maximum = transcribe, ASR_LOCK, SAMPLE_RATE * MAX_RECORDING_SECONDS * 2 + 44
        elif self.path == "/speech":
            handle, lock, maximum = speech, TTS_LOCK, 4096
        else:
            self.respond(HTTPStatus.NOT_FOUND, {})
            return
        if not lock.acquire(blocking=False):
            self.respond(HTTPStatus.TOO_MANY_REQUESTS, {"error": "busy"})
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 1 <= size <= maximum:
                raise ValueError("Invalid payload size")
            self.connection.settimeout(10)
            payload = self.rfile.read(size)
            if len(payload) != size:
                raise ValueError("Incomplete request")
            self.respond(HTTPStatus.OK, handle(payload))
        except (ValueError, TypeError, UnicodeError, TimeoutError):
            self.respond(HTTPStatus.BAD_REQUEST, {"error": "invalid_input"})
        except Exception as error:
            print(f"Inference failed: {type(error).__name__}", flush=True)
            self.respond(HTTPStatus.SERVICE_UNAVAILABLE, {"error": "unavailable"})
        finally:
            lock.release()


if __name__ == "__main__":
    VOICE = load_voice()
    RECOGNIZER = load_recognizer()
    print("Interview speech ready", flush=True)
    ThreadingHTTPServer(("0.0.0.0", 8078), SpeechHandler).serve_forever()
