import { useCallback, useEffect, useRef, useState } from 'react'
import { readGmvWorkspace, runGmvCommand, type GmvWorkspace, type GmvCommand, type GmvScenario } from '@/api/gmvWorkspace'

// 页面以账号会话为 key。切换账号或离开时不接收上一个请求的结果。
export function useGmvWorkspace(enabled = true, scenario: GmvScenario = 'basic') {
  const [state, setState] = useState<GmvWorkspace>()
  const [busy, setBusy] = useState<'read' | GmvCommand['action']>()
  const [error, setError] = useState('')
  const request = useRef<AbortController | null>(null)

  const execute = useCallback(async (command?: GmvCommand) => {
    if (request.current) return
    const pending = new AbortController()
    request.current = pending
    setBusy(command?.action ?? 'read')
    setError('')
    try {
      const result = command ? await runGmvCommand(command, scenario) : await readGmvWorkspace(pending.signal, scenario)
      if (!pending.signal.aborted) {
        setState(result)
        return result
      }
    } catch (reason) {
      if (!pending.signal.aborted) {
        const response = (reason as { response?: { data?: { message?: string } } }).response
        setError(response?.data?.message || (command
          ? '未能确认执行结果，请先刷新进度再操作。' : '暂时无法读取日报进度，请重试。'))
      }
    } finally {
      if (request.current === pending) {
        request.current = null
        setBusy(undefined)
      }
    }
  }, [scenario])

  useEffect(() => {
    if (enabled) void execute()
    return () => {
      request.current?.abort()
      request.current = null
    }
  }, [execute, enabled])

  return { state, execute, busy, error }
}
