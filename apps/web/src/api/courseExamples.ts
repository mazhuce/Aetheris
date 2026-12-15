import http from './http'
import { captureSession, isCurrentSession } from '@/auth/authState'

export interface CourseExampleResult {
  columns: string[]
  rows: (string | null)[][]
  truncated: boolean
}

export async function previewCourseExample(sql: string, signal: AbortSignal, onRetry?: () => void) {
  const session = captureSession()
  const preview = () => http.post<CourseExampleResult>('/api/learning/course-examples/preview', { sql }, { signal })
    .then(({ data }) => data)
  try {
    return await preview()
  } catch (error) {
    // 仅教材只读试跑可重试，用户离开、切换账号、SQL 报错或限流均不重放。
    const status = (error as { response?: { status?: number } })?.response?.status
    if (signal.aborted || status !== 503 || !isCurrentSession(session)) throw error
    onRetry?.()
    await new Promise((resolve) => window.setTimeout(resolve, 750))
    if (signal.aborted || !isCurrentSession(session)) throw error
    return preview()
  }
}
