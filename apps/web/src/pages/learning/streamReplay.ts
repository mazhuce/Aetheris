interface PaymentDelivery {
  eventId: string
  occurredAt: number
  arrivedAt: number
  amount: number
}

export type AdmissionRule = 'cutoff' | 'watermark'

const WINDOW_SECONDS = 300
const LATENESS_SECONDS = 120
export const checkpointPosition = 5

// V42 支付样例。时间表示同一业务日从 10:00:00 起算的秒数。
export const paymentDeliveries: readonly PaymentDelivery[] = [
  { eventId: 'PAY-101', occurredAt: 15, arrivedAt: 20, amount: 100 },
  { eventId: 'PAY-102', occurredAt: 270, arrivedAt: 330, amount: 40 },
  { eventId: 'PAY-101', occurredAt: 15, arrivedAt: 340, amount: 100 },
  { eventId: 'PAY-103', occurredAt: 300, arrivedAt: 345, amount: 70 },
  { eventId: 'PAY-104', occurredAt: 190, arrivedAt: 420, amount: 25 },
  { eventId: 'PAY-105', occurredAt: 120, arrivedAt: 421, amount: 60 },
  { eventId: 'PAY-103', occurredAt: 300, arrivedAt: 480, amount: 70 },
  { eventId: 'PAY-106', occurredAt: 599, arrivedAt: 660, amount: 30 },
  { eventId: 'PAY-105', occurredAt: 120, arrivedAt: 670, amount: 60 },
  { eventId: 'PAY-107', occurredAt: 600, arrivedAt: 1080, amount: 80 },
  { eventId: 'PAY-106', occurredAt: 599, arrivedAt: 1090, amount: 30 },
  { eventId: 'PAY-108', occurredAt: 420, arrivedAt: 1141, amount: 20 },
  { eventId: 'PAY-108', occurredAt: 420, arrivedAt: 1142, amount: 20 },
  { eventId: 'PAY-104', occurredAt: 190, arrivedAt: 1143, amount: 25 }
]

type Decision = 'accepted' | 'late' | 'duplicate'
type Recovery = 'new' | 'before_checkpoint' | 'after_restart'

export interface ProcessedDelivery extends PaymentDelivery {
  position: number
  windowStart: number
  decision: Decision
  recovery?: Recovery
}

interface WindowAmount {
  start: number
  online: number
  offline: number
}

export function streamClock(seconds: number): string {
  const offset = 10 * 3600 + seconds
  return [Math.floor(offset / 3600), Math.floor(offset / 60) % 60, offset % 60]
    .map((part) => String(part).padStart(2, '0')).join(':')
}

export function replayPayments(position: number, rule: AdmissionRule) {
  const seen = new Map<string, number>()
  const amounts = new Map<number, WindowAmount>()
  const deliveries: ProcessedDelivery[] = []
  let maxOccurred: number | undefined

  for (const [index, event] of paymentDeliveries.slice(0, position).entries()) {
    const current = index + 1
    const windowStart = Math.floor(event.occurredAt / WINDOW_SECONDS) * WINDOW_SECONDS
    const windowEnd = windowStart + WINDOW_SECONDS
    const first = seen.get(event.eventId)
    let decision: Decision

    if (first !== undefined) {
      decision = 'duplicate'
    } else {
      const closed = rule === 'cutoff'
        ? event.arrivedAt > windowEnd + LATENESS_SECONDS
        : maxOccurred !== undefined && maxOccurred - LATENESS_SECONDS >= windowEnd
      decision = closed ? 'late' : 'accepted'
      seen.set(event.eventId, current)
      maxOccurred = Math.max(maxOccurred ?? event.occurredAt, event.occurredAt)

      const amount = amounts.get(windowStart) ?? { start: windowStart, online: 0, offline: 0 }
      amount.offline += event.amount
      if (decision === 'accepted') amount.online += event.amount
      amounts.set(windowStart, amount)
    }

    const recovery = current <= checkpointPosition ? undefined
      : first === undefined ? 'new'
      : first <= checkpointPosition ? 'before_checkpoint'
      : 'after_restart'
    deliveries.push({ ...event, position: current, windowStart, decision, recovery })
  }

  return {
    deliveries,
    windows: [...amounts.values()].sort((left, right) => left.start - right.start),
    watermark: maxOccurred === undefined ? undefined : maxOccurred - LATENESS_SECONDS
  }
}
