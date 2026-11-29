import http from './http'

export type SpeechTone = 'question' | 'feedback' | 'neutral'

export interface SpeechEnvelope {
  fps: number
  values: number[]
}

const base = '/api/ai/interview'

export function checkInterviewSpeech(signal: AbortSignal): Promise<boolean> {
  return http.get<{ available: boolean }>(`${base}/speech`, { timeout: 4000, signal })
    .then((response) => response.data.available)
}

export function synthesizeInterviewSpeech(text: string, tone: SpeechTone, signal: AbortSignal) {
  return http.post<SpeechEnvelope & { wav: string }>(`${base}/speech`, { text, tone }, { timeout: 50000, signal })
    .then((response) => response.data)
}

export function transcribeInterviewSpeech(recording: Blob, signal: AbortSignal): Promise<string> {
  return http.post<{ text: string }>(`${base}/transcribe`, recording, {
    headers: { 'Content-Type': 'audio/wav' }, timeout: 50000, signal
  }).then((response) => response.data.text)
}
