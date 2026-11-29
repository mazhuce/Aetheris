import { useCallback, useEffect, useRef, useState } from 'react'
import { transcribeInterviewSpeech } from '@/api/interviewSpeech'

const SAMPLE_RATE = 16_000
const MAX_SECONDS = 60
type RecordingStatus = 'idle' | 'requesting' | 'recording' | 'transcribing'

interface Capture {
  abort: AbortController
  stream?: MediaStream
  recorder?: MediaRecorder
  limit?: ReturnType<typeof setTimeout>
}

function release(capture: Capture) {
  clearTimeout(capture.limit)
  capture.stream?.getTracks().forEach((track) => track.stop())
}

async function convertToWav(recording: Blob): Promise<Blob> {
  const decoder = new AudioContext()
  let decoded: AudioBuffer
  try {
    decoded = await decoder.decodeAudioData(await recording.arrayBuffer())
  } finally {
    await decoder.close()
  }
  const length = Math.min(SAMPLE_RATE * MAX_SECONDS, Math.floor(decoded.duration * SAMPLE_RATE))
  if (length < SAMPLE_RATE / 4) throw new Error('short_recording')
  const context = new OfflineAudioContext(1, length, SAMPLE_RATE)
  const source = context.createBufferSource()
  source.buffer = decoded
  source.connect(context.destination)
  source.start()
  const pcm = (await context.startRendering()).getChannelData(0)
  const buffer = new ArrayBuffer(44 + pcm.length * 2)
  const writer = new DataView(buffer)
  const label = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index++) writer.setUint8(offset + index, value.charCodeAt(index))
  }
  label(0, 'RIFF')
  writer.setUint32(4, buffer.byteLength - 8, true)
  label(8, 'WAVE')
  label(12, 'fmt ')
  writer.setUint32(16, 16, true)
  writer.setUint16(20, 1, true)
  writer.setUint16(22, 1, true)
  writer.setUint32(24, SAMPLE_RATE, true)
  writer.setUint32(28, SAMPLE_RATE * 2, true)
  writer.setUint16(32, 2, true)
  writer.setUint16(34, 16, true)
  label(36, 'data')
  writer.setUint32(40, pcm.length * 2, true)
  for (let index = 0; index < pcm.length; index++) {
    writer.setInt16(44 + index * 2, Math.round(Math.min(1, Math.max(-1, pcm[index])) * 32767), true)
  }
  return new Blob([buffer], { type: 'audio/wav' })
}

export function useInterviewRecording(active: boolean) {
  const [status, setStatus] = useState<RecordingStatus>('idle')
  const [issue, setIssue] = useState<string>()
  const capture = useRef<Capture | null>(null)
  const supported = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia
    && typeof MediaRecorder !== 'undefined' && typeof AudioContext !== 'undefined' && typeof OfflineAudioContext !== 'undefined'

  const cancel = useCallback(() => {
    const previous = capture.current
    capture.current = null
    previous?.abort.abort()
    const recorder = previous?.recorder
    if (recorder) {
      recorder.ondataavailable = recorder.onstop = recorder.onerror = null
      if (recorder.state !== 'inactive') recorder.stop()
    }
    if (previous) release(previous)
    setStatus('idle')
    setIssue(undefined)
  }, [])

  useEffect(() => {
    if (active) return cancel
  }, [active, cancel])

  const start = async (onTranscript: (text: string) => void) => {
    if (!active || !supported || capture.current) return
    const take: Capture = { abort: new AbortController() }
    capture.current = take
    const current = () => capture.current === take
    const finish = (error?: string) => {
      if (!current()) return
      cancel()
      setIssue(error)
    }
    setStatus('requesting')
    setIssue(undefined)
    try {
      take.stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
        video: false
      })
      if (!current()) {
        release(take)
        return
      }
      const chunks: Blob[] = []
      const recorder = take.recorder = new MediaRecorder(take.stream)
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data) }
      recorder.onerror = () => finish('麦克风录音中断，请重试。')
      recorder.onstop = async () => {
        release(take)
        if (!current()) return
        setStatus('transcribing')
        try {
          if (!chunks.length) throw new Error('short_recording')
          const wav = await convertToWav(new Blob(chunks, { type: recorder.mimeType }))
          if (!current()) return
          const text = await transcribeInterviewSpeech(wav, take.abort.signal)
          if (!current()) return
          if (text.trim()) {
            onTranscript(text.trim())
            finish()
          } else {
            finish('没识别到声音，请再说一次或直接输入。')
          }
        } catch (error) {
          finish((error as Error).message === 'short_recording'
            ? '录音太短，请再说一次。' : '转写未能完成，请重新录音或直接输入。')
        }
      }
      recorder.start()
      setStatus('recording')
      take.limit = setTimeout(() => {
        if (recorder.state === 'recording') recorder.stop()
      }, (MAX_SECONDS - 1) * 1000)
    } catch (error) {
      const name = (error as Error).name
      finish(name === 'NotAllowedError' ? '麦克风权限未开启，可在浏览器地址栏授权。'
        : name === 'NotFoundError' ? '未检测到麦克风，可直接输入。' : '麦克风启动失败，请检查设备后重试。')
    }
  }

  const stop = () => {
    const recorder = capture.current?.recorder
    if (recorder?.state === 'recording') recorder.stop()
  }

  return { status, issue, supported, start, stop, cancel }
}
