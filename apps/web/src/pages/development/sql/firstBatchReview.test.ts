import { describe, expect, it } from 'vitest'
import type { GmvWorkspace } from '@/api/gmvWorkspace'
import { reconcile } from '@/pages/learning/orderReconciliation'
import { firstBatchEvidence, firstBatchReview } from './firstBatchReview'

const dt = '2026-08-01'
const orders = { columns: ['dt', 'order_id', 'shop_id', 'amount'], rows: [[dt, '18', 'B', '4.9']], truncated: false }
const daily = { columns: ['dt', 'order_count', 'gmv'], rows: [[dt, '1', '4.9']], truncated: false }
const workspace: GmvWorkspace = {
  dt, revision: 5, late: true, stages: {},
  raw: {
    columns: ['dt', 'order_id', 'shop_id', 'quantity', 'unit_price', 'is_deleted', 'updated_at'],
    rows: [
      [dt, '18', 'B', '2', '4.90', 'false', dt + ' 11:00:00'],
      [dt, '18', 'B', '1', '4.90', 'false', dt + ' 11:12:00'],
      [dt, '19', 'A', '1', '6.30', 'true', dt + ' 12:00:00'],
      [dt, '20', 'A', '-1', '2.50', 'false', dt + ' 13:00:00'],
      [dt, '18', 'B', '3', '4.90', 'false', '2026-08-02 00:15:00']
    ],
    truncated: false
  },
  firstIssue: { orders, daily, at: '2026-08-01T21:00:00Z' }
}

describe('首批订单对照', () => {
  it('旧口径保留两次有效更新，剔除删除、负数和次日更正', () => {
    const review = firstBatchReview(workspace)!
    expect(review).toMatchObject({ legacy: 1470, cleaned: 490, difference: 980 })
    expect(review.rows.map((row) => row.difference)).toEqual([980, 0, 0])
    expect(firstBatchEvidence(review)).toEqual([
      '旧日报 14.70 元，首版 4.90 元，相差 9.80 元。',
      '订单 18 · 门店 B · 旧报表 14.70 元 → 首版 4.90 元'
    ])
  })

  it('没有首版记录时不拿更正后的数据猜测首版金额', () => {
    expect(firstBatchReview({ ...workspace, firstIssue: undefined })).toBeUndefined()
    expect(firstBatchReview({ ...workspace, firstIssue: undefined, late: false })).toBeUndefined()
  })

  it('手填能加总时，还要识别旧日报和首版金额与实际结果不符', () => {
    const review = firstBatchReview(workspace)
    const correct = { stores: '14.7', daily: '14.70', cleaned: '4.9', orders: '9.80' }
    expect(reconcile(correct, review)).toContain('金额与工作区首批记录一致')
    expect(reconcile({ ...correct, stores: '11', daily: '11', orders: '6.10' }, review)).toContain('与首批旧日报不符')
    expect(reconcile({ ...correct, cleaned: '10', orders: '4.70' }, review)).toContain('与工作区首版不符')
  })
})
