import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readGmvWorkspace, runGmvCommand, type GmvWorkspace } from '@/api/gmvWorkspace'
import GmvWorkspacePage from './GmvWorkspacePage'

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
function show(state: GmvWorkspace = initial) {
  vi.mocked(readGmvWorkspace).mockResolvedValue(state)
  render(<MemoryRouter initialEntries={['/development/training/gmv?lesson=warehouse']}><GmvWorkspacePage /></MemoryRouter>)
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
    expect(runGmvCommand).toHaveBeenCalledWith({ stage: 'clean', action: 'preview', revision: 0, sql: 'SELECT dt FROM gmv_raw' })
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
    expect(runGmvCommand).toHaveBeenCalledWith({ action: 'publish', revision: 3 })
    expect(screen.getByText(/首版 · 1 笔订单 · 10.00 元/)).toBeInTheDocument()
  })
})
