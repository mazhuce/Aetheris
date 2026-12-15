import type { GmvTable, GmvWorkspace } from '@/api/gmvWorkspace'
import { correctionLines } from '../development/sql/gmvFlow'
import { firstBatchEvidence, firstBatchReview, yuan } from '../development/sql/firstBatchReview'

export interface GmvEvidence {
  revision: number
  dt: string
  at: string
  late: boolean
  orderCount: number
  storeCount: number
  amount: string
  firstBatch: string[]
  correction: string[]
}

function cents(value: string | null) {
  if (!value || !/^-?\d+(?:\.\d{1,2}0*)?$/.test(value.trim())) return NaN
  const amount = Math.round(Number(value) * 100)
  return Number.isSafeInteger(amount) ? amount : NaN
}

function agreesWithOrders(orders: GmvTable, daily: GmvTable, date: string) {
  if (orders.truncated || daily.truncated || daily.rows.length !== 1) return false
  const [day, count, amount] = daily.rows[0]
  return day === date && orders.rows.length > 0 && Number(count) === orders.rows.length
    && orders.rows.every(([dt, id, shop]) => dt === date && id && shop)
    && new Set(orders.rows.map((row) => row[1])).size === orders.rows.length
    && Number.isSafeInteger(cents(amount))
    && orders.rows.reduce((sum, row) => sum + cents(row[3]), 0) === cents(amount)
}

function agreesWithStores(orders: GmvTable, stores: GmvTable, date: string) {
  if (stores.truncated) return false
  const totals = new Map<string, { count: number; amount: number }>()
  for (const [, , shop, amount] of orders.rows) {
    if (!shop) return false
    const value = totals.get(shop) ?? { count: 0, amount: 0 }
    value.count++
    value.amount += cents(amount)
    totals.set(shop, value)
  }
  for (const [day, shop, count, amount] of stores.rows) {
    if (!shop || day !== date) return false
    const expected = totals.get(shop)
    if (!expected || expected.count !== Number(count) || expected.amount !== cents(amount)) return false
    totals.delete(shop)
  }
  return totals.size === 0
}

// 预览、旧版本、未重新发布的补数均不能作为求职成果。仅保留可复核的信息，不带 SQL 和个人笔记。
export function buildGmvEvidence(state: GmvWorkspace): GmvEvidence | undefined {
  const { dt, late, firstIssue, published, stages: { clean, store, daily } } = state
  if (!published || published.stale || published.revision !== state.revision
    || !clean || clean.stale || !store || store.stale || !daily || daily.stale
    || !agreesWithOrders(clean.result, published.result, dt)
    || !agreesWithOrders(clean.result, daily.result, dt)) return

  const stores = store.result.rows
  const [, count, value] = published.result.rows[0]
  if (!agreesWithStores(clean.result, store.result, dt)) return

  const hasFirstIssue = late && firstIssue && agreesWithOrders(firstIssue.orders, firstIssue.daily, dt)
  const review = (!late || hasFirstIssue) && !state.raw.truncated ? firstBatchReview(state) : undefined
  return {
    revision: published.revision, dt, at: published.at, late,
    orderCount: Number(count), storeCount: stores.length, amount: yuan(cents(value)),
    firstBatch: review ? firstBatchEvidence(review) : [],
    correction: hasFirstIssue ? correctionLines(state) : []
  }
}
