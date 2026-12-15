import type { ProjectView } from '@/api/learning'
import type { GmvStage, GmvWorkspace, GmvTable, GmvArtifact } from '@/api/gmvWorkspace'

export const stages: GmvStage[] = ['clean', 'store', 'daily']
export const projectPath = '/learning/projects/proj-gmv'
export const stageCopy = {
  clean: {
    title: '清洗订单', input: 'gmv_raw', output: 'gmv_clean',
    request: '同一订单可能更新多次。先按订单号保留更新时间最晚的一行，再排除已删除或数量不为正的订单。金额按数量乘单价算。',
    fields: 'dt, order_id, shop_id, amount',
    hint: '按 order_id 分组，用 ROW_NUMBER() 给每组按 updated_at 从晚到早编号。在外层选第一行，再检查 is_deleted 和 quantity。也可以用 DISTINCT ON。',
    starter: 'SELECT *\nFROM gmv_raw\nORDER BY order_id, updated_at',
    lesson: 'warehouse'
  },
  store: {
    title: '汇总门店', input: 'gmv_clean', output: 'gmv_store',
    request: '用刚才保存的订单明细，算出每个门店每天有几笔订单、成交了多少钱。一家门店一天只留一行。',
    fields: 'dt, shop_id, order_count, gmv',
    hint: '明细表里每行是一笔订单。按日期和门店分组，用 COUNT(*) 数订单，SUM(amount) 算成交额。',
    starter: 'SELECT *\nFROM gmv_clean\nORDER BY shop_id, order_id',
    lesson: 'grain'
  },
  daily: {
    title: '生成日报', input: 'gmv_store', output: 'gmv_daily',
    request: '从门店汇总表算出全平台每天的订单总数和成交额。门店的行数和订单笔数是两件事。',
    fields: 'dt, order_count, gmv',
    hint: '同一天可能有多家门店。按日期分组，分别对订单数 order_count 和门店成交额 gmv 求和。',
    starter: 'SELECT *\nFROM gmv_store\nORDER BY shop_id',
    lesson: 'metrics'
  }
}

export function nextStep(state: GmvWorkspace) {
  return stages.find((key) => !state.stages[key] || state.stages[key]?.stale) ?? 'publish'
}

export function stageInput(state: GmvWorkspace, key: GmvStage): GmvTable | undefined {
  if (key === 'clean') return state.raw
  const previous = state.stages[key === 'store' ? 'clean' : 'store']
  return previous?.stale ? undefined : previous?.result
}

export function reportNumbers(record?: GmvArtifact) {
  const row = record?.result.rows[0]
  return row ? { orders: row[1], amount: Number(row[2]).toFixed(2) } : undefined
}

export function deliveryLine(state: GmvWorkspace) {
  const record = state.published
  const numbers = reportNumbers(record)
  if (!record || !numbers) return ''
  const issue = record.stale ? '上次发布' : state.late ? '更正后' : '首版'
  return `${issue} · ${numbers.orders} 笔订单 · ${numbers.amount} 元${record.stale ? '（已过期）' : ''}`
}

export function projectStepLabel(step: ProjectView['workspaceStep']) {
  if (!step) return '从清洗模拟订单开始'
  if (step === 'done') return '更正日报已发布'
  if (step === 'late') return '首版已发布，可接收次日更正'
  if (step === 'publish') return '待核对并发布'
  return '下一步 · ' + stageCopy[step].title
}

// 对比学员两次实际产出的表。以分为单位，避免浮点减法把 199 元显示成 198.999…。
export function correctionLines(state: GmvWorkspace): string[] {
  const { firstIssue, stages } = state
  if (!firstIssue || !state.late || !stages.clean || stages.clean.stale || !stages.daily || stages.daily.stale) return []
  const cents = (amount: string | null) => Math.round(Number(amount) * 100)
  const money = (amount: number) => (amount / 100).toFixed(2) + ' 元'
  const before = cents(firstIssue.daily.rows[0][2])
  const after = cents(stages.daily.result.rows[0][2])
  const delta = after - before
  const lines = [`首版 ${money(before)} → 更正后 ${money(after)}，${delta < 0 ? '减少' : '增加'} ${money(Math.abs(delta))}。`]
  const orders = (table: GmvTable) => new Map(table.rows.map(([, id, shop, amount]) => [id, { shop, value: cents(amount) }]))
  const oldRows = orders(firstIssue.orders)
  const newRows = orders(stages.clean.result)
  for (const id of new Set([...oldRows.keys(), ...newRows.keys()])) {
    const old = oldRows.get(id)
    const current = newRows.get(id)
    if (old?.value === current?.value && old?.shop === current?.shop) continue
    const shop = old && current && old.shop !== current.shop ? `${old.shop} → ${current.shop}` : current?.shop ?? old?.shop
    lines.push(`订单 ${id} · 门店 ${shop} · ${money(old?.value ?? 0)} → ${money(current?.value ?? 0)}`)
  }
  return lines
}

export function workspaceStatus(state: GmvWorkspace) {
  const next = nextStep(state)
  if (next !== 'publish') return `${state.late ? '收到更正，' : ''}下一步 · ${stageCopy[next].title}`
  if (!state.published || state.published.stale) return projectStepLabel('publish')
  return projectStepLabel(state.late ? 'done' : 'late')
}
