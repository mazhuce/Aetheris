import { useState } from 'react'
import { Radio } from 'antd'
import DataSurface from '@/components/DataSurface'
import type { GmvWorkspace } from '@/api/gmvWorkspace'
import { firstBatchReview, yuan } from './firstBatchReview'

export default function OrderReview({ state }: { state: GmvWorkspace }) {
  const [selected, select] = useState<string>()
  const review = firstBatchReview(state)
  if (!review) return null
  const order = review.rows.find((row) => row.id === selected)
  return (
    <DataSurface title="旧日报为什么多算了钱？" label="逐单对账"
      description="只对比首批订单。旧报表把未删除、数量为正的每条更新都算了一次。选一个订单号，查看它的原始记录。">
      <div className="gmv-review">
        <p>旧日报 <strong>{yuan(review.legacy)} 元</strong>，你交的首版 <strong>{yuan(review.cleaned)} 元</strong>。
          哪一笔能解释 {yuan(review.difference)} 元的差额？</p>
        <Radio.Group aria-label="选择要核对的订单" value={selected} onChange={(event) => select(event.target.value)}>
          {review.rows.map(({ id }) => <Radio.Button key={id} value={id}>{id}</Radio.Button>)}
        </Radio.Group>
        <div role="status" aria-live="polite">
          {order && (
            <>
              <strong>门店 {order.shop} · 订单 {order.id}</strong>
              <ul>{order.versions.map((line) => <li key={line}>{line}</li>)}</ul>
              <p>旧报表 {yuan(order.legacy)} 元，首版 {yuan(order.cleaned)} 元，差额 {yuan(order.difference)} 元。</p>
              {order.difference === 0 ? '这笔两边金额相同。再找找看，哪一单在同一天传过多次？'
                : order.difference === review.difference
                  ? '这笔解释了全部差额。旧报表多算了同一笔订单的早期版本。写交接单时，把保留哪一行和原因讲清楚。'
                  : '这笔只能解释部分差额。继续检查其他订单。'}
            </>
          )}
        </div>
      </div>
    </DataSurface>
  )
}
