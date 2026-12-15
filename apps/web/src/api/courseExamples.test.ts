import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import http from './http'
import { previewCourseExample } from './courseExamples'
import { resetAuthState, setAuthenticated } from '@/auth/authState'

vi.mock('./http', () => ({ default: { post: vi.fn() } }))

const temporary = { response: { status: 503 } }
const data = { columns: ['n'], rows: [['1']], truncated: false }
const login = (id: number) => setAuthenticated({ id, role: 'viewer', username: 'viewer' + id, accessVersion: 1, permissionVersion: 1 })

describe('教材试跑的短暂不可用处理', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.mocked(http.post).mockReset()
    login(1)
  })
  afterEach(() => {
    resetAuthState()
    vi.useRealTimers()
  })

  it('同一会话内仅 503 自动重试一次', async () => {
    vi.mocked(http.post).mockRejectedValueOnce(temporary).mockResolvedValueOnce({ data })
    const onRetry = vi.fn()
    const controller = new AbortController()
    const query = previewCourseExample('SELECT 1', controller.signal, onRetry)
    await vi.advanceTimersByTimeAsync(200)
    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(http.post).toHaveBeenCalledTimes(1)
    await vi.runAllTimersAsync()
    expect(await query).toEqual(data)
    expect(http.post).toHaveBeenCalledTimes(2)
    expect(http.post).toHaveBeenLastCalledWith('/api/learning/course-examples/preview', { sql: 'SELECT 1' }, { signal: controller.signal })
  })

  it.each(['换人', '退出章节'])('在等待期间%s则不再次发送', async (reason) => {
    vi.mocked(http.post).mockRejectedValueOnce(temporary)
    const controller = new AbortController()
    const done = expect(previewCourseExample('SELECT 1', controller.signal)).rejects.toBe(temporary)
    await vi.advanceTimersByTimeAsync(100)
    if (reason === '换人') login(2)
    else controller.abort()
    await vi.runAllTimersAsync()
    await done
    expect(http.post).toHaveBeenCalledTimes(1)
  })

  it.each([400, 401, 403, 429, 503])('状态码 %i 有明确的发送上限', async (status) => {
    const error = { response: { status } }
    vi.mocked(http.post).mockRejectedValue(error)
    const result = expect(previewCourseExample('SELECT 1', new AbortController().signal)).rejects.toBe(error)
    await vi.runAllTimersAsync()
    await result
    expect(http.post).toHaveBeenCalledTimes(status === 503 ? 2 : 1)
  })
})
