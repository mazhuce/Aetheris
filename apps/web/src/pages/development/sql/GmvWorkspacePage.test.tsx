import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readGmvWorkspace, runGmvCommand, type GmvWorkspace } from '@/api/gmvWorkspace'
import GmvWorkspacePage from './GmvWorkspacePage'
import { dailyChecks } from './gmvDailyChecks'

vi.mock('@/api/gmvWorkspace', () => ({ readGmvWorkspace: vi.fn(), runGmvCommand: vi.fn() }))

const raw = { columns: ['dt', 'order_id'], rows: [['2026-08-01', '1001']], truncated: false }
const initial: GmvWorkspace = { revision: 0, dt: '2026-08-01', raw, late: false, stages: {} }
const saved = {
  revision: 1, stale: false, sql: 'SELECT dt, order_id, shop_id, amount FROM gmv_raw', at: '2026-08-01T12:00:00Z',
  result: { columns: ['dt', 'order_id', 'shop_id', 'amount'], rows: [['2026-08-01', '1001', '10', '10']], truncated: false }
}
const ready: GmvWorkspace = {
  ...initial, revision: 3,
  stages: {
    clean: saved,
    store: { ...saved, revision: 2, result: { ...raw, columns: ['dt', 'shop_id', 'order_count', 'gmv'], rows: [['2026-08-01', '10', '1', '10']] } },
    daily: { ...saved, revision: 3, result: { ...raw, columns: ['dt', 'order_count', 'gmv'], rows: [['2026-08-01', '1', '10']] } }
  }
}
function show(state: GmvWorkspace = initial, multi = false) {
  vi.mocked(readGmvWorkspace).mockResolvedValue(state)
  const path = '/development/training/gmv?lesson=warehouse' + (multi ? '&scenario=multi-day' : '')
  render(<MemoryRouter initialEntries={[path]}><GmvWorkspacePage /></MemoryRouter>)
}

describe('成交日报实训工作区', () => {
  beforeEach(() => vi.resetAllMocks())

  it('错误试跑保留 SQL 和输入表，不解锁后续步骤', async () => {
    show()
    const editor = await screen.findByLabelText('清洗订单 SQL')
    fireEvent.change(editor, { target: { value: 'SELECT dt FROM gmv_raw' } })
    vi.mocked(runGmvCommand).mockResolvedValue({ ...initial, run: { stage: 'clean', passed: false, message: '请补齐订单号' } })
    fireEvent.click(screen.getByRole('button', { name: /试跑/ }))
    expect(await screen.findByText('请补齐订单号')).toBeInTheDocument()
    expect(runGmvCommand).toHaveBeenCalledWith({ stage: 'clean', action: 'preview', revision: 0, sql: 'SELECT dt FROM gmv_raw' }, 'basic')
    expect(editor).toHaveValue('SELECT dt FROM gmv_raw')
    expect(screen.getByText('1001')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /汇总门店/ })).toBeDisabled()
    expect(screen.getByRole('link', { name: /返回实战项目/ })).toHaveAttribute('href', '/learning/projects/proj-gmv?lesson=warehouse')
  })

  it('保存途中锁定编辑器，其他标签已保存时刷新进度并保留本页草稿', async () => {
    let fail!: (reason: Error) => void
    vi.mocked(runGmvCommand).mockReturnValue(new Promise((_, reject) => { fail = reject }))
    show()
    const editor = await screen.findByLabelText('清洗订单 SQL')
    fireEvent.change(editor, { target: { value: 'SELECT order_id FROM gmv_raw' } })
    fireEvent.click(screen.getByRole('button', { name: '校验并保存' }))
    expect(editor).toHaveAttribute('readonly')
    fail(new Error('revision'))
    expect(await screen.findByText(/请先刷新进度/)).toBeInTheDocument()
    vi.mocked(readGmvWorkspace).mockResolvedValue({ ...initial, revision: 1, stages: { clean: saved } })
    fireEvent.click(screen.getByRole('button', { name: /刷新进度/ }))
    expect(await screen.findByLabelText('汇总门店 SQL')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /清洗订单/ }))
    expect(screen.getByLabelText('清洗订单 SQL')).toHaveValue('SELECT order_id FROM gmv_raw')
    fireEvent.click(screen.getByRole('button', { name: '恢复已保存 SQL' }))
    expect(screen.getByLabelText('清洗订单 SQL')).toHaveValue(saved.sql)
  })

  it('有未保存的上游修改时禁止发布，恢复后才可发布已对账的结果', async () => {
    show(ready)
    expect(await screen.findByRole('button', { name: '模拟发布日报' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: /清洗订单/ }))
    fireEvent.change(screen.getByLabelText('清洗订单 SQL'), { target: { value: 'SELECT * FROM gmv_raw' } })
    fireEvent.click(screen.getByRole('button', { name: /核对发布/ }))
    expect(screen.getByRole('button', { name: '模拟发布日报' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: /清洗订单/ }))
    fireEvent.click(screen.getByRole('button', { name: '恢复已保存 SQL' }))
    fireEvent.click(screen.getByRole('button', { name: /核对发布/ }))
    vi.mocked(runGmvCommand).mockResolvedValue({ ...ready, revision: 4, published: ready.stages.daily })
    fireEvent.click(screen.getByRole('button', { name: '模拟发布日报' }))
    await waitFor(() => expect(screen.getByRole('button', { name: '接收次日更正' })).toBeEnabled())
    expect(runGmvCommand).toHaveBeenCalledWith({ action: 'publish', revision: 3 }, 'basic')
    expect(screen.getByText(/首版 · 1 笔订单 · 10.00 元/)).toBeInTheDocument()
  })

  it('切换场景重新取数，保留教材来源，进阶查询只提交给进阶接口', async () => {
    show()
    fireEvent.click(await screen.findByRole('link', { name: /进阶选练/ }))
    expect(await screen.findByRole('heading', { name: '多日成交日报' })).toBeInTheDocument()
    expect(readGmvWorkspace).toHaveBeenLastCalledWith(expect.any(AbortSignal), 'multi-day')
    expect(screen.getByRole('link', { name: '切回基础日报' })).toHaveAttribute('href', '/development/training/gmv?lesson=warehouse')
    expect(screen.getByLabelText('清洗订单 SQL')).toHaveDisplayValue(/event_id/)
    vi.mocked(runGmvCommand).mockResolvedValue({ ...initial, run: { stage: 'clean', passed: false, message: '检查并列版本' } })
    fireEvent.click(screen.getByRole('button', { name: /试跑/ }))
    expect(await screen.findByText('检查并列版本')).toBeInTheDocument()
    expect(runGmvCommand).toHaveBeenCalledWith(expect.objectContaining({ action: 'preview' }), 'multi-day')
    fireEvent.click(screen.getByRole('link', { name: '切回基础日报' }))
    expect(await screen.findByRole('heading', { name: '成交日报' })).toBeInTheDocument()
    expect(screen.getByLabelText('清洗订单 SQL')).toHaveValue('SELECT *\nFROM gmv_raw\nORDER BY order_id, updated_at')
  })

  const a = '2026-08-01'
  const b = '2026-08-02'
  const table = (rows: GmvWorkspace['raw']['rows']) => ({ ...raw, rows })
  const corrected: GmvWorkspace = {
    ...initial, late: true, revision: 8, raw: table([[a, '2002'], [b, '2006'], [a, '2002']]),
    firstIssue: {
      orders: table([[a, '2002', null, '29.5'], [b, '2006', null, '40']]),
      daily: table([[a, '1', '29.5'], [b, '1', '40']]), at: saved.at
    },
    stages: {
      clean: { ...saved, result: table([[b, '2006', null, '40'], [a, '2002', '9002', '59']]) },
      store: { ...saved, result: table([[a, '9002', '1', '59'], [b, null, '1', '40']]) },
      daily: { ...saved, result: table([[b, '1', '40'], [a, '1', '59']]) }
    }
  }
  it('按业务日对齐顺序不同的两版日报，展示空门店和未受影响的日期', async () => {
    show(corrected, true)
    const first = within(await screen.findByRole('region', { name: a + ' 对账' }))
    expect(first.getByText(/门店 未知 → 9002/)).toHaveTextContent('29.50 元 → 59.00 元')
    expect(first.getByText(/增加 29.50 元/)).toBeInTheDocument()
    const second = within(screen.getByRole('region', { name: b + ' 对账' }))
    expect(second.getByText(/门店待确认 · 1 笔 · 40.00 元/)).toBeInTheDocument()
    expect(second.getByText(/金额未变/)).toBeInTheDocument()
    expect(screen.queryByText('回项目写交接单')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '模拟发布日报' })).toBeEnabled()
  })

  it('总额相同但日期错位时拦截发布', async () => {
    show({ ...corrected, stages: { ...corrected.stages,
      daily: { ...saved, result: table([[a, '1', '40'], [b, '1', '59']]) } } }, true)
    expect(await screen.findByRole('button', { name: '模拟发布日报' })).toBeDisabled()
    expect(screen.getByText(/金额或笔数对不上/)).toBeInTheDocument()
  })

  it('同一天两组门店金额互换，即使总额相同也要复查', () => {
    const result = dailyChecks({ ...initial, stages: {
      clean: { ...saved, result: table([[a, '1', '9001', '30'], [a, '2', null, '20']]) },
      store: { ...saved, result: table([[a, '9001', '1', '20'], [a, null, '1', '30']]) },
      daily: { ...saved, result: table([[a, '2', '50']]) }
    } })
    expect(result).toMatchObject([{ matches: false, orderAmount: 5000, storeAmount: 5000, dailyAmount: 5000 }])
  })

  it('缺日、同日重复、缺金额或结果被截断都不能发布', () => {
    for (const result of [
      table([[a, '1', '59']]),
      table([[a, '1', '59'], [a, '1', '59']]),
      table([[b, '1', null], [a, '1', '59']]),
      { ...corrected.stages.daily!.result, truncated: true }
    ]) {
      expect(dailyChecks({ ...corrected, stages: { ...corrected.stages, daily: { ...saved, result } } })).toEqual([])
    }
  })
})
