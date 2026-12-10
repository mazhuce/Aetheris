import { useState } from 'react'
import { Button, Radio, Space } from 'antd'
import DataSurface from '@/components/DataSurface'
import StatusBadge from '@/components/StatusBadge'
import {
  checkpointPosition, paymentDeliveries, replayPayments, streamClock,
  type AdmissionRule, type ProcessedDelivery
} from './streamReplay'

const rules = {
  cutoff: '按发生时间进入五分钟窗口。首条投递到达时间不晚于窗口结束后两分钟时，计入在线金额。',
  watermark: '推演水位取已见最大事件时间减两分钟。用前一条水位判断窗口是否已关闭，再处理当前事件并推进水位。'
}

const decisions: Record<ProcessedDelivery['decision'], { text: string; tone: 'success' | 'warning' | 'neutral' }> = {
  accepted: { text: '在线入账', tone: 'success' },
  late: { text: '留待回补', tone: 'warning' },
  duplicate: { text: '重复投递', tone: 'neutral' }
}

const recoveryLabels: Record<NonNullable<ProcessedDelivery['recovery']>, string> = {
  new: '恢复后首次见到',
  before_checkpoint: '检查点已有',
  after_restart: '恢复后已经见过'
}

export default function StreamReplayLesson() {
  const [position, setPosition] = useState(0)
  const [rule, setRule] = useState<AdmissionRule>('cutoff')
  const { windows, watermark, deliveries } = replayPayments(position, rule)
  const latest = deliveries.at(-1)
  const finished = position === paymentDeliveries.length

  return (
    <DataSurface
      title="支付流推演"
      label="支付流推演"
      description="用实训同一批投递，逐条比较在线金额与离线基线。然后从检查点继续读取，判断哪些事件已经处理过。"
    >
      <div className="course-stream">
        <Radio.Group
          aria-label="在线入账规则"
          value={rule}
          onChange={(event) => setRule(event.target.value as AdmissionRule)}
        >
          <Radio.Button value="cutoff">固定截止</Radio.Button>
          <Radio.Button value="watermark">教学水位线</Radio.Button>
        </Radio.Group>
        <p>{rules[rule]}</p>

        <Space wrap>
          <Button type="primary" disabled={finished} onClick={() => setPosition((current) =>
            Math.min(current + 1, paymentDeliveries.length)
          )}>读取下一条投递</Button>
          <Button disabled={position === checkpointPosition} onClick={() => setPosition(checkpointPosition)}>
            定位检查点（第 5 条）
          </Button>
          <Button disabled={position === 0} onClick={() => setPosition(0)}>从头读取</Button>
        </Space>
        <div className="course-stream-status" role="status">
          <strong>已读 {position} / {paymentDeliveries.length} 条</strong>
          {latest && <span>最近投递 {latest.eventId} {decisions[latest.decision].text}</span>}
          {rule === 'watermark' && <span>水位 {watermark === undefined ? '待首条事件' : streamClock(watermark)}</span>}
        </div>

        {windows.length > 0 && (
          <div className="course-stream-results">
            <table>
              <caption>各窗口金额（元，按已读投递去重）</caption>
              <thead>
                <tr>
                  <th scope="col">窗口起点</th>
                  <th scope="col">在线</th>
                  <th scope="col">离线</th>
                  <th scope="col">回补差额</th>
                </tr>
              </thead>
              <tbody>
                {windows.map((window) => (
                  <tr key={window.start}>
                    <th scope="row">{streamClock(window.start)}</th>
                    <td>{window.online}</td>
                    <td>{window.offline}</td>
                    <td>{window.offline - window.online}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {latest ? (
          <div className="course-stream-log">
            <h3>投递记录</h3>
            <ol reversed start={position} aria-label="已读投递，最新在上">
              {[...deliveries].reverse().map((event) => {
                const decision = decisions[event.decision]
                const recovery = event.position === checkpointPosition ? '检查点位置'
                  : event.recovery ? recoveryLabels[event.recovery] : undefined
                return (
                  <li key={event.position}>
                    <div>
                      <strong>{event.eventId} · {event.amount} 元</strong>
                      <small>发生 {streamClock(event.occurredAt)}，到达 {streamClock(event.arrivedAt)}</small>
                    </div>
                    <div>
                      <StatusBadge tone={decision.tone} dot={false}>{decision.text}</StatusBadge>
                      <small>窗口 {streamClock(event.windowStart)}</small>
                      {recovery && <small>{recovery}</small>}
                    </div>
                  </li>
                )
              })}
            </ol>
          </div>
        ) : <p>先读一条投递，判断它应计入哪个窗口。</p>}
      </div>
    </DataSurface>
  )
}
