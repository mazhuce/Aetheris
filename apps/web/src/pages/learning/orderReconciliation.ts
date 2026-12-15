import type { FirstBatchReview } from '@/pages/development/sql/firstBatchReview'

// 手填数字先核算术，发布后还要核对同一批实际数据。
export const amountFields = [
  ['stores', '各店合计'],
  ['daily', '旧日报'],
  ['cleaned', '清洗后合计'],
  ['orders', '逐单差额合计']
] as const

export type Amounts = Partial<Record<typeof amountFields[number][0], string>>

export function hasAmounts(values: Amounts = {}) {
  return amountFields.some(([key]) => values[key]?.trim())
}

export function readAmounts(value: unknown): Amounts {
  const amounts: Amounts = {}
  if (!value || typeof value !== 'object') return amounts
  for (const [key] of amountFields) {
    const entry = (value as Record<string, unknown>)[key]
    if (typeof entry === 'string') amounts[key] = entry
  }
  return amounts
}

// 金额按分计算，最多 12 位整数，确保差额仍在安全整数范围内。
function cents(text: string) {
  if (!/^-?\d{1,12}(\.\d{1,2})?$/.test(text)) return NaN
  const [integer, fraction = ''] = text.replace(/^-/, '').split('.')
  const magnitude = Number(integer) * 100 + Number(fraction.padEnd(2, '0'))
  return text.startsWith('-') ? -magnitude : magnitude
}

export function reconcile(values: Amounts, review?: FirstBatchReview) {
  const inputs = amountFields.map(([key]) => values[key]?.trim() ?? '')
  if (inputs.some((text) => text && !Number.isFinite(cents(text)))) return '请填写数字，金额最多保留两位小数。'
  const [stores, daily, cleaned, orders] = inputs.map(cents)
  if (Number.isFinite(stores) && Number.isFinite(daily) && stores !== daily) {
    return '各店合计与旧日报对不上。先看日期、删除标记和数量条件是否一致。'
  }
  if (!Number.isFinite(daily) || !Number.isFinite(cleaned)) return '先填旧日报和清洗后的金额，看看两边差多少。'
  const amount = daily - cleaned
  const difference = `旧日报减去清洗后合计，差额为 ${(amount / 100).toFixed(2)} 元。`
  if (!Number.isFinite(orders)) return difference + '再把每笔订单的差额相加，看能否解释这个数。'
  if (orders !== amount) return difference + '逐单差额还没对上，请检查是否漏了订单或算反了方向。'
  if (!Number.isFinite(stores)) return difference + '再填各店合计，核对旧日报。'
  if (review) {
    if (daily !== review.legacy) return difference + '手填数字相互吻合，但与首批旧日报不符。请回工作区按订单核对有没有漏算旧版本。'
    if (cleaned !== review.cleaned) return difference + '与工作区首版不符。请先排除次日更正，再核对清洗后的金额。'
    return difference + '两处加总都对得上，金额与工作区首批记录一致。请写出是哪笔订单造成的差额。'
  }
  return difference + '两处加总都对得上。还需回看原始订单，确认筛选条件和保留的版本。'
}
