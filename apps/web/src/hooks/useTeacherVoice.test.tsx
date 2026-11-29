import { act, renderHook } from '@testing-library/react'
import { synthesizeInterviewSpeech } from '@/api/interviewSpeech'
import { useTeacherVoice } from './useTeacherVoice'

vi.mock('@/api/interviewSpeech', () => ({ synthesizeInterviewSpeech: vi.fn() }))

describe('useTeacherVoice', () => {
  let utterance: SpeechSynthesisUtterance
  const synth = { speaking: false, pending: false, getVoices: vi.fn(), speak: vi.fn(), cancel: vi.fn() }
  beforeEach(() => {
    vi.useFakeTimers()
    synth.speaking = false
    synth.pending = false
    synth.getVoices.mockReturnValue([{ lang: 'zh-CN', localService: true }])
    synth.speak.mockImplementation((value: SpeechSynthesisUtterance) => { utterance = value })
    synth.cancel.mockClear()
    vi.stubGlobal('speechSynthesis', synth)
    vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} })
  })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  it('等待实际 start 才驱动嘴型，关闭后旧回调不能重新启动', () => {
    const { result, rerender } = renderHook(({ active }) => useTeacherVoice(active), { initialProps: { active: true } })
    act(() => result.current.speak('你好'))
    act(() => vi.advanceTimersByTime(500))
    expect(result.current.playing).toBe(false)
    expect(result.current.mouth).toBe(0)
    const oldStart = utterance.onstart!
    act(() => { synth.speaking = true; utterance.onstart?.({} as SpeechSynthesisEvent); vi.advanceTimersByTime(220) })
    expect(result.current.playing).toBe(true)
    expect(result.current.mouth).toBeGreaterThan(0)
    rerender({ active: false })
    act(() => { oldStart.call(utterance, {} as SpeechSynthesisEvent); vi.advanceTimersByTime(500) })
    expect(result.current.playing).toBe(false)
    expect(result.current.mouth).toBe(0)
    expect(synth.cancel).toHaveBeenCalledTimes(1)
  })

  it('不抢占其他语音，缺少中文语音提供文字降级', () => {
    const { result } = renderHook(() => useTeacherVoice(true))
    synth.speaking = true
    act(() => result.current.speak('你好'))
    expect(synth.cancel).not.toHaveBeenCalled()
    expect(result.current.issue).toContain('其他语音')
    synth.speaking = false
    synth.getVoices.mockReturnValue([{ lang: 'en-US', localService: true }, { lang: 'zh-CN', localService: false }])
    act(() => result.current.speak('你好'))
    expect(result.current.issue).toContain('中文语音')
    expect(result.current.mouth).toBe(0)
  })

  it('结束与错误都会清零并停止节奏', () => {
    const { result } = renderHook(() => useTeacherVoice(true))
    act(() => { result.current.speak('你好'); utterance.onstart?.({} as SpeechSynthesisEvent); vi.advanceTimersByTime(220) })
    act(() => utterance.onerror?.({} as SpeechSynthesisErrorEvent))
    act(() => vi.advanceTimersByTime(1000))
    expect(result.current.playing).toBe(false)
    expect(result.current.mouth).toBe(0)
    expect(result.current.issue).toContain('未能完成')
  })

  it('试听嘴型以音频时间定位，关闭释放音频并忽略旧播放回调', async () => {
    let sample!: { currentTime: number; paused: boolean; onplaying?: () => void; onended?: () => void; pause: ReturnType<typeof vi.fn>; load: ReturnType<typeof vi.fn> }
    vi.stubGlobal('Audio', class {
      currentTime = .04
      paused = false
      onplaying?: () => void
      onended?: () => void
      pause = vi.fn()
      load = vi.fn()
      removeAttribute = vi.fn()
      play = vi.fn(async () => { this.onplaying?.() })
      constructor() { sample = this }
    })
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ fps: 25, values: [0, .8, .2] }) })))
    const { result, rerender } = renderHook(({ active }) => useTeacherVoice(active), { initialProps: { active: true } })
    await act(async () => { await result.current.playSample() })
    act(() => vi.advanceTimersByTime(20))
    expect(result.current.playing).toBe(true)
    expect(result.current.mouth).toBe(.8)
    const oldPlaying = sample.onplaying!
    rerender({ active: false })
    act(() => oldPlaying())
    expect(sample.pause).toHaveBeenCalled()
    expect(sample.load).toHaveBeenCalled()
    expect(result.current.mouth).toBe(0)
    expect(result.current.playing).toBe(false)
  })

  it('先播短句并预取下一句，停止时取消仍在等待的语音请求', async () => {
    const audio = {
      currentTime: 0, paused: false, src: '',
      onplaying: undefined as (() => void) | undefined,
      pause: vi.fn(), load: vi.fn(), removeAttribute: vi.fn(),
      play: vi.fn(async () => { audio.onplaying?.() })
    }
    vi.stubGlobal('Audio', vi.fn(function () { return audio }))
    vi.stubGlobal('URL', class extends URL {
      static createObjectURL = vi.fn(() => 'blob:interview-test')
      static revokeObjectURL = vi.fn()
    })
    const synthesize = vi.mocked(synthesizeInterviewSpeech)
    synthesize.mockReset()
    synthesize.mockResolvedValueOnce({ wav: 'AA==', fps: 25, values: [0.50] })
    synthesize.mockImplementationOnce((_phrase, _tone, signal) =>
      new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('cancelled')))))
    const { result } = renderHook(() => useTeacherVoice(true))
    await act(async () => { void result.current.playSpeech('你先核对了口径。你如何验证这个数字？', 'feedback') })
    expect(synthesize.mock.calls.map(([phrase]) => phrase)).toEqual(['你先核对了口径。', '你如何验证这个数字？'])
    expect(result.current.playing).toBe(true)
    act(() => result.current.stop())
    expect(synthesize.mock.calls[1][2].aborted).toBe(true)
    expect(result.current.playing).toBe(false)
  })
})
