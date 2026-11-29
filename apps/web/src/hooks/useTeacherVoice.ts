import { useCallback, useEffect, useRef, useState } from 'react'
import { synthesizeInterviewSpeech, type SpeechEnvelope, type SpeechTone } from '@/api/interviewSpeech'
import { INTERVIEW_AUDIO_ASSETS } from '@/components/interviewAssets'

const SPEECH_MOVEMENT = [.15, .68, .3, .86, 0, .42, .7, .12]
const SAMPLE_SOURCE = `${INTERVIEW_AUDIO_ASSETS}sample.mp3`

function speechText(text: string): string {
  const plain = text.replace(/```[\s\S]*?```/g, '见文字中的代码。')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^[\s>*#-]+/gm, '')
    .replace(/[*_`]/g, '')
    .replace(/\n+/g, '。')
    .replace(/。(?=[。，！？])/g, '')
    .trim()
  if (plain.length <= 320) return plain
  const prefix = plain.slice(0, 306)
  const lastStop = Math.max(prefix.lastIndexOf('。'), prefix.lastIndexOf('？'), prefix.lastIndexOf('！'))
  return `${lastStop > 80 ? prefix.slice(0, lastStop + 1) : prefix + '。'}其余内容请查看文字。`
}

function speechPhrases(text: string): string[] {
  const phrases = text.match(/[^。！？；!?]+[。！？；!?]*/g) ?? [text]
  const first = phrases[0]
  const shortOpening = first.match(/^.{7,22}?[，、：,]/u)?.[0]
  if (shortOpening && first.length > 26) phrases.splice(0, 1, shortOpening, first.slice(shortOpening.length))
  return phrases.length <= 5 ? phrases : [...phrases.slice(0, 4), phrases.slice(4).join('')]
}

export function useTeacherVoice(active: boolean) {
  const [playing, setPlaying] = useState(false)
  const [preparing, setPreparing] = useState(false)
  const [mouth, setMouth] = useState(0)
  const [issue, setIssue] = useState<string | null>(null)
  const session = useRef(0)
  const enabled = useRef(active)
  enabled.current = active
  const cleanup = useRef<(() => void) | null>(null)
  const lastClip = useRef<{ text: string; tone: SpeechTone; parts: Map<string, SpeechEnvelope & { wav: string }> } | null>(null)

  const stop = useCallback(() => {
    session.current++
    cleanup.current?.()
    cleanup.current = null
    setPreparing(false)
    setPlaying(false)
    setMouth(0)
    setIssue(null)
  }, [])

  useEffect(() => {
    if (active && 'speechSynthesis' in window) window.speechSynthesis.getVoices()
    return stop
  }, [active, stop])

  const speak = useCallback((text: string) => {
    stop()
    if (!enabled.current || !text.trim()) return
    if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
      setIssue('此浏览器不支持朗读，请阅读文字内容。')
      return
    }
    const synth = window.speechSynthesis
    // 不取消其他组件或应用已在播放的语音。
    if (synth.speaking || synth.pending) {
      setIssue('浏览器正在播放其他语音，请稍后重试。')
      return
    }
    const voice = synth.getVoices().find((candidate) => candidate.localService && /^zh([-_]|$)/i.test(candidate.lang))
    if (!voice) {
      setIssue('浏览器暂时没有可用的本地中文语音。')
      return
    }
    const id = session.current
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = voice.lang
    utterance.voice = voice
    utterance.rate = .95
    let started = false
    let finished = false
    let timer: ReturnType<typeof setInterval> | undefined
    let tick = 0
    const current = () => id === session.current && enabled.current
    cleanup.current = () => {
      if (timer) clearInterval(timer)
      utterance.onstart = utterance.onend = utterance.onerror = null
      utterance.onboundary = utterance.onpause = utterance.onresume = null
      if (!finished && (synth.pending || (started && synth.speaking))) synth.cancel()
    }
    const pulse = () => {
      if (timer) clearInterval(timer)
      timer = setInterval(() => {
        if (current()) setMouth(SPEECH_MOVEMENT[tick++ % SPEECH_MOVEMENT.length])
      }, 110)
    }
    utterance.onstart = () => {
      if (!current()) return
      started = true
      setPlaying(true)
      pulse()
    }
    utterance.onboundary = () => { if (current() && started) setMouth(.7) }
    utterance.onpause = () => {
      clearInterval(timer)
      if (!current()) return
      setPlaying(false)
      setMouth(0)
    }
    utterance.onresume = () => {
      if (!current() || !started) return
      setPlaying(true)
      pulse()
    }
    utterance.onend = () => {
      if (current()) {
        finished = true
        stop()
      }
    }
    utterance.onerror = () => {
      if (!current()) return
      finished = true
      stop()
      setIssue('朗读未能完成，可以重试。')
    }
    try {
      synth.speak(utterance)
    } catch {
      stop()
      setIssue('无法启动浏览器朗读。')
    }
  }, [stop])

  const playClip = useCallback(async (utterance?: { text: string; tone: SpeechTone }) => {
    stop()
    if (!enabled.current) return
    const id = session.current
    const abort = new AbortController()
    const audio = new Audio()
    let envelope: SpeechEnvelope | undefined
    let objectUrl: string | undefined
    let finishSegment: (() => void) | undefined
    let frame = 0
    const current = () => id === session.current && enabled.current
    cleanup.current = () => {
      abort.abort()
      cancelAnimationFrame(frame)
      audio.onplaying = audio.onended = audio.onerror = audio.onpause = audio.onwaiting = null
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
      finishSegment?.()
    }
    const update = () => {
      if (!current()) return
      const value = envelope?.values[Math.floor(audio.currentTime * envelope.fps)] ?? 0
      setMouth(audio.paused ? 0 : Math.max(0, Math.min(1, value)))
      frame = requestAnimationFrame(update)
    }
    const restMouth = () => {
      cancelAnimationFrame(frame)
      if (current()) setMouth(0)
    }
    const unavailable = (message: string) => {
      if (!current()) return
      stop()
      setIssue(message)
    }
    audio.onplaying = () => {
      if (!current()) return
      setPreparing(false)
      setPlaying(true)
      cancelAnimationFrame(frame)
      update()
    }
    audio.onwaiting = () => {
      restMouth()
      if (current()) setPlaying(false)
    }
    audio.onpause = () => {
      restMouth()
      if (current()) setPlaying(false)
    }
    audio.onended = () => {
      if (!current()) return
      if (utterance) finishSegment?.()
      else stop()
    }
    audio.onerror = () => unavailable('音频无法播放，请重试或阅读文字。')
    setPreparing(true)
    try {
      if (utterance) {
        const { text, tone } = utterance
        const cached = lastClip.current
        const parts = cached?.text === text && cached.tone === tone ? cached.parts : new Map<string, SpeechEnvelope & { wav: string }>()
        lastClip.current = { text, tone, parts }
        const phrases = speechPhrases(text)
        const fetchPart = async (phrase: string) => {
          const existing = parts.get(phrase)
          if (existing) return existing
          const clip = await synthesizeInterviewSpeech(phrase, tone, abort.signal)
          if (!clip.wav || clip.fps <= 0 || !Array.isArray(clip.values)) throw new Error('speech')
          if (current()) parts.set(phrase, clip)
          return clip
        }
        let next: Promise<SpeechEnvelope & { wav: string }> | undefined = fetchPart(phrases[0])
        for (let index = 0; next; index++) {
          const clip = await next
          if (!current()) return
          const following = phrases[index + 1]
          next = following ? fetchPart(following) : undefined
          // The next request runs while the current clip plays. Surface a failed request at the next clip.
          void next?.catch(() => undefined)
          envelope = clip
          const data = Uint8Array.from(atob(clip.wav), (byte) => byte.charCodeAt(0))
          objectUrl = URL.createObjectURL(new Blob([data], { type: 'audio/wav' }))
          const ended = new Promise<void>((resolve) => { finishSegment = resolve })
          audio.src = objectUrl
          await audio.play()
          await ended
          if (!current()) return
          finishSegment = undefined
          restMouth()
          setPlaying(false)
          setPreparing(!!next)
          URL.revokeObjectURL(objectUrl)
          objectUrl = undefined
        }
        stop()
      } else {
        audio.src = SAMPLE_SOURCE
        const readEnvelope = fetch(`${INTERVIEW_AUDIO_ASSETS}envelope.json`, { signal: abort.signal })
          .then(async (response) => {
            if (response.ok) envelope = await response.json() as SpeechEnvelope
          }).catch(() => undefined)
        await Promise.all([audio.play(), readEnvelope])
      }
    } catch (error) {
      const status = (error as { response?: { status?: number } }).response?.status
      unavailable((error as Error).name === 'NotAllowedError' ? '请点击播放按钮开启声音。'
        : status === 429 ? '语音服务正忙，请稍后重试。' : '面试播报暂不可用，可以继续阅读文字。')
    }
  }, [stop])

  const playSample = useCallback(() => playClip(), [playClip])
  const playSpeech = useCallback((text: string, tone: SpeechTone) => {
    const spoken = speechText(text)
    if (spoken) return playClip({ text: spoken, tone })
  }, [playClip])

  return { speak, playSample, playSpeech, stop, playing, preparing, mouth, issue }
}
