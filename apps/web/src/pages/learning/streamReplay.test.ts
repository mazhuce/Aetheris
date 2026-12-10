import { describe, expect, it } from 'vitest'
import { checkpointPosition, paymentDeliveries, replayPayments, streamClock } from './streamReplay'

describe('payment stream walkthrough', () => {
  it('uses the first delivery with an inclusive cutoff and keeps offline totals separate', () => {
    const { deliveries, windows } = replayPayments(paymentDeliveries.length, 'cutoff')

    expect(deliveries[4].decision).toBe('accepted')
    expect(deliveries[5].decision).toBe('late')
    expect(deliveries[3].windowStart).toBe(300)
    expect(windows).toEqual([
      { start: 0, online: 165, offline: 225 },
      { start: 300, online: 100, offline: 120 },
      { start: 600, online: 0, offline: 80 }
    ])
  })

  it('distinguishes events recovered from the checkpoint state and repeats seen after restart', () => {
    const { deliveries } = replayPayments(paymentDeliveries.length, 'cutoff')

    expect(deliveries.slice(checkpointPosition).map(({ recovery }) => recovery)).toEqual([
      'new', 'before_checkpoint', 'new', 'after_restart', 'new',
      'after_restart', 'new', 'after_restart', 'before_checkpoint'
    ])
  })

  it('evaluates watermark admission using event time independently of arrival cutoffs', () => {
    const cutoff = replayPayments(6, 'cutoff')
    const watermark = replayPayments(6, 'watermark')

    expect(cutoff.windows[0].online).toBe(165)
    expect(watermark.windows[0].online).toBe(225)
    expect(watermark.deliveries[5].decision).toBe('accepted')
    expect(streamClock(watermark.watermark!)).toBe('10:03:00')
    expect(streamClock(-105)).toBe('09:58:15')
  })
})
