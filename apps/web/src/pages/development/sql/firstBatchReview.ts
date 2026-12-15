import type { GmvWorkspace } from '@/api/gmvWorkspace'

export function yuan(cents: number) {
  return (cents / 100).toFixed(2)
}

interface OrderCheck {
  id: string
  shop: string
  versions: string[]
  legacy: number
  cleaned: number
}

// 仅对照 V45 首批。次日到达的记录仍属于同一业务日，不能混入去重差额。
export function firstBatchReview(state?: GmvWorkspace) {
  if (!state) return
  const { clean, daily } = state.stages
  const first = state.late ? state.firstIssue
    : clean && !clean.stale && daily && !daily.stale ? { orders: clean.result, daily: daily.result } : undefined
  if (!first || !first.daily.rows.length) return
  const orders = new Map<string, OrderCheck>()
  for (const [dt, id, shop, quantity, price, deleted, at] of state.raw.rows) {
    if (dt !== state.dt || !at?.startsWith(state.dt) || !id || !shop) continue
    const row: OrderCheck = orders.get(id) ?? { id, shop, versions: [], legacy: 0, cleaned: 0 }
    const include = deleted === 'false' && Number(quantity) > 0
    const value = Number(quantity) * Math.round(Number(price) * 100)
    const status = include ? `旧报表计入 ${yuan(value)} 元` : deleted === 'true' ? '已删除，两边都不计入' : '数量不为正，两边都不计入'
    row.versions.push(`${at.slice(11, 19)} · ${quantity} 件 × ${price} 元 · ${status}`)
    if (include) row.legacy += value
    orders.set(id, row)
  }
  if (!orders.size) return
  for (const [, id, , amount] of first.orders.rows) {
    const row = id && orders.get(id)
    if (!row) return
    row.cleaned = Math.round(Number(amount) * 100)
  }
  const rows = [...orders.values()].map((row) => ({ ...row, difference: row.legacy - row.cleaned }))
  const legacy = rows.reduce((sum, row) => sum + row.legacy, 0)
  const cleaned = Math.round(Number(first.daily.rows[0][2]) * 100)
  const difference = rows.reduce((sum, row) => sum + row.difference, 0)
  if (legacy - cleaned !== difference) return
  return { rows, legacy, cleaned, difference }
}

export type FirstBatchReview = NonNullable<ReturnType<typeof firstBatchReview>>

export function firstBatchEvidence(review: FirstBatchReview) {
  return [
    `旧日报 ${yuan(review.legacy)} 元，首版 ${yuan(review.cleaned)} 元，相差 ${yuan(review.difference)} 元。`,
    ...review.rows.filter((row) => row.difference !== 0).map((row) =>
      `订单 ${row.id} · 门店 ${row.shop} · 旧报表 ${yuan(row.legacy)} 元 → 首版 ${yuan(row.cleaned)} 元`)
  ]
}
