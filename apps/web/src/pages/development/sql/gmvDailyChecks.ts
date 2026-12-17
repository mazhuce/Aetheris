import type { GmvTable, GmvWorkspace } from '@/api/gmvWorkspace'

export function businessDates(state: GmvWorkspace) {
  return [...new Set(state.raw.rows.map(([dt]) => dt).filter((dt): dt is string => !!dt))].sort()
}

const cents = (value: string | null) => value?.trim() ? Math.round(Number(value) * 100) : NaN
const total = (rows: GmvTable['rows']) => rows.reduce((sum, row) => sum + cents(row[3]), 0)

// 学员无需按日期排序。逐日、逐门店核对，避免跨日错账在总额中抵消。
export function dailyChecks(state: GmvWorkspace) {
  const { clean, store, daily } = state.stages
  if (state.raw.truncated || !clean || !store || !daily || [clean, store, daily].some(step => step.stale || step.result.truncated)) return []
  const dates = businessDates(state)
  if ([clean, store, daily].some(step => step.result.rows.some(([dt]) => !dt || !dates.includes(dt)))) return []
  const ids = clean.result.rows.map(row => row[1])
  if (ids.some(id => !id) || new Set(ids).size !== ids.length) return []
  const reports = new Map(daily.result.rows.map(row => [row[0], row]))
  if (reports.size !== daily.result.rows.length || reports.size !== dates.length) return []
  if (daily.result.rows.some(row => !Number.isSafeInteger(Number(row[1])) || !Number.isSafeInteger(cents(row[2])))) return []
  if ([clean, store].some(step => step.result.rows.some(row => !Number.isSafeInteger(cents(row[3]))))) return []
  return dates.map(dt => {
    const orders = clean.result.rows.filter(row => row[0] === dt)
    const shops = store.result.rows.filter(row => row[0] === dt)
    const report = reports.get(dt)!
    const missing = orders.filter(row => row[2] === null)
    const orderAmount = total(orders)
    const storeAmount = total(shops)
    const storeCount = shops.reduce((sum, row) => sum + Number(row[2]), 0)
    const dailyCount = Number(report[1])
    const dailyAmount = cents(report[2])
    const groups = new Set(orders.map(row => row[2]))
    const matches = orders.length > 0 && Number.isSafeInteger(orderAmount)
      && orders.length === storeCount && storeCount === dailyCount
      && orderAmount === storeAmount && storeAmount === dailyAmount
      && shops.every(([, shop, count, amount]) => {
        const items = orders.filter(row => row[2] === shop)
        return groups.delete(shop) && items.length === Number(count) && total(items) === cents(amount)
      }) && groups.size === 0
    return { dt, matches, orderCount: orders.length, orderAmount, storeCount, storeAmount, shopCount: shops.length,
      dailyCount, dailyAmount, missingCount: missing.length, missingAmount: total(missing) }
  })
}
