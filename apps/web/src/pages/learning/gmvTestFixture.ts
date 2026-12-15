import type { GmvArtifact, GmvTable, GmvWorkspace } from '@/api/gmvWorkspace'

const dt = '2026-08-01'
const firstAt = '2026-08-01T21:00:00Z'
const correctedAt = '2026-08-02T09:00:00Z'
const raw: GmvTable = {
  columns: ['dt', 'order_id', 'shop_id', 'quantity', 'unit_price', 'is_deleted', 'updated_at'],
  rows: [
    [dt, '18', 'B', '2', '4.90', 'false', dt + ' 11:00:00'],
    [dt, '18', 'B', '1', '4.90', 'false', dt + ' 11:12:00']
  ],
  truncated: false
}

export function publishedWorkspace(late: boolean): GmvWorkspace {
  const amount = late ? '14.70' : '4.90'
  const at = late ? correctedAt : firstAt
  const table = (columns: string[], row: string[]): GmvTable => ({ columns, rows: [row], truncated: false })
  const orders = (gmv: string) => table(['dt', 'order_id', 'shop_id', 'amount'], [dt, '18', 'B', gmv])
  const daily = (gmv: string) => table(['dt', 'order_count', 'gmv'], [dt, '1', gmv])
  const store = table(['dt', 'shop_id', 'order_count', 'gmv'], [dt, 'B', '1', amount])
  const artifact = (revision: number, result: GmvTable): GmvArtifact => ({
    revision, sql: 'SELECT 1', stale: false, at, result
  })
  const revision = late ? 9 : 4
  return {
    revision, dt, late,
    raw: late ? { ...raw, rows: [...raw.rows, [dt, '18', 'B', '3', '4.90', 'false', '2026-08-02 00:15:00']] } : raw,
    stages: {
      clean: artifact(revision - 3, orders(amount)),
      store: artifact(revision - 2, store),
      daily: artifact(revision - 1, daily(amount))
    },
    firstIssue: late ? { orders: orders('4.90'), daily: daily('4.90'), at: firstAt } : undefined,
    published: artifact(revision, daily(amount))
  }
}
