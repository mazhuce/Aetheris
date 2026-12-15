import { useEffect, useState } from 'react'
import { useAuthSession } from '@/hooks/useAuthSession'
import { practiceQuestions, type QuestionHistory } from './courseQuestions'

const allKeys = new Set(practiceQuestions.map(({ id }) => id))

function readHistory(key?: string): { records: QuestionHistory; local: boolean } {
  if (!key) return { records: {}, local: false }
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? '{}')
    const records: QuestionHistory = {}
    if (value && typeof value === 'object') {
      for (const [id, mark] of Object.entries(value)) {
        if (allKeys.has(id) && (mark === 'miss' || mark === 'pass')) records[id] = mark
      }
    }
    return { records, local: true }
  } catch {
    return { records: {}, local: false }
  }
}

// 仅保存本账号的题号和复习状态。页面随登录会话重建，不存口述内容、作答文本或身份信息。
export function useQuestionHistory() {
  const session = useAuthSession()
  const key = session.status === 'authenticated' ? 'aetheris.learning.review.v1.' + session.user.id : undefined
  const [{ records, local }, setState] = useState(() => readHistory(key))
  useEffect(() => {
    if (!key) return
    const handleStorage = (event: StorageEvent) => {
      if (!event.key || event.key === key) setState(readHistory(key))
    }
    window.addEventListener('storage', handleStorage)
    return () => window.removeEventListener('storage', handleStorage)
  }, [key])

  function record(id: string, correct: boolean, independent = false) {
    const base = local ? readHistory(key).records : records
    // 看过随堂解析后改选不立即移出错题，独立复练答对才移出。
    const mark = correct && (independent || base[id] !== 'miss') ? 'pass' : 'miss'
    const next: QuestionHistory = { ...base, [id]: mark }
    if (key) {
      try {
        localStorage.setItem(key, JSON.stringify(next))
        setState({ records: next, local: true })
        return
      } catch { /* 无痕或存储已满时仍可完成本轮。 */ }
    }
    setState({ records: next, local: false })
  }

  return { records, record, local }
}
