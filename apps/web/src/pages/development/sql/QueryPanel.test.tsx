import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { runAdhocQuery } from '@/api/metadata'
import SqlDevelopmentPage from './index'
import { QueryTable } from './QueryPanel'

vi.mock('@/api/metadata', () => ({
  listDataSources: vi.fn(async () => [{ id: 3, name: '订单库', type: 'PostgreSQL', host: null }]),
  runAdhocQuery: vi.fn()
}))

describe('普通查询与实训共用的结果表', () => {
  it.each([true, false])('同名列不串值，相同的两行不合并，空值有标识（紧凑模式 %s）', (compact) => {
    const data = { columns: ['id', 'id', '备注'], rows: [[1, 2, null], [1, 2, null]] }
    render(<QueryTable result={data} compact={compact} />)
    expect(screen.getAllByRole('columnheader', { name: 'id' })).toHaveLength(2)
    const rows = screen.getAllByRole('row').filter((row) => within(row).queryAllByRole('cell').length > 0)
    expect(rows).toHaveLength(2)
    for (const row of rows) expect(within(row).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['1', '2', 'NULL'])
  })

  it('普通工作台不指定数据源时可以写 SQL，无法执行，切换页签不丢内容', async () => {
    render(<MemoryRouter><SqlDevelopmentPage /></MemoryRouter>)
    const first = screen.getByRole('tab')
    const editor = screen.getByRole('textbox')
    fireEvent.change(editor, { target: { value: 'SELECT 1' } })
    expect(screen.getByRole('button', { name: /执行查询/ })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: /新建查询/ }))
    expect(await screen.findByRole('textbox')).toHaveValue('')
    fireEvent.click(first)
    expect(await screen.findByRole('textbox')).toHaveValue('SELECT 1')
    expect(screen.getByRole('link', { name: '成交日报实训' })).toHaveAttribute('href', '/development/training/gmv')
    expect(runAdhocQuery).not.toHaveBeenCalled()
  })
})
