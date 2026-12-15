import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readGmvWorkspace, type GmvWorkspace } from '@/api/gmvWorkspace'
import { setAuthenticated } from '@/auth/authState'
import { publishedWorkspace } from './gmvTestFixture'
import LearningInterviewPage from './interview'

vi.mock('@/api/gmvWorkspace', () => ({ readGmvWorkspace: vi.fn() }))
vi.mock('@/components/ExpertDrawer', () => ({ InterviewRoom: () => <div>普通面试会话</div> }))

function signIn(id: number) {
  setAuthenticated({ id, username: `learner-${id}`, role: 'viewer', accessVersion: 1, permissionVersion: 1 })
}

function page(path = '/learning/interview?project=proj-gmv') {
  render(<MemoryRouter initialEntries={[path]}><LearningInterviewPage /></MemoryRouter>)
}

function reveal() {
  fireEvent.click(screen.getByRole('button', { name: '答完了，查看要点' }))
}

function assess(label: '我能讲清楚' | '还要再练' = '我能讲清楚') {
  fireEvent.click(screen.getByRole('button', { name: label }))
}

describe('成交日报项目面试', () => {
  beforeEach(() => {
    vi.mocked(readGmvWorkspace).mockReset()
    signIn(1)
  })

  it('逐题揭示本人证据并能复练薄弱点', async () => {
    vi.mocked(readGmvWorkspace).mockResolvedValue(publishedWorkspace(true))
    page()

    await screen.findByRole('heading', { name: '成交额口径' })
    expect(screen.getByRole('img', { name: '机器人' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '返回求职作品' })).toHaveAttribute('href', '/learning/portfolio')
    expect(screen.queryByRole('region', { name: '我的日报证据' })).toBeNull()
    expect(screen.queryByText('普通面试会话')).toBeNull()

    fireEvent.change(screen.getByRole('textbox', { name: '口述提纲（可选）' }), { target: { value: '先按订单号去重' } })
    reveal()
    expect(screen.getByRole('heading', { name: '对照要点' })).toHaveFocus()
    expect(screen.getByText(/1 家门店，共 1 笔订单，成交额 14\.70 元/)).toBeInTheDocument()
    expect(screen.getByText('先按订单号去重')).toBeInTheDocument()
    assess('还要再练')

    expect(screen.getByRole('heading', { name: '首批对账差额' })).toHaveFocus()
    expect(screen.getByRole('textbox', { name: '口述提纲（可选）' })).toHaveValue('')
    reveal()
    expect(screen.getByText('旧日报 14.70 元，首版 4.90 元，相差 9.80 元。')).toBeInTheDocument()
    assess()
    expect(screen.getByRole('heading', { name: '发布前核对' })).toHaveFocus()
    reveal()
    assess()

    expect(screen.getByRole('heading', { name: '次日补数重发' })).toHaveFocus()
    reveal()
    expect(within(screen.getByRole('region', { name: '我的日报证据' }))
      .getByText('首版 4.90 元 → 更正后 14.70 元，增加 9.80 元。')).toBeInTheDocument()
    assess()

    expect(screen.getByRole('heading', { name: '本轮练习回顾' })).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: '复练成交额口径' }))
    expect(screen.getByRole('heading', { name: '成交额口径' })).toHaveFocus()
    reveal()
    assess()
    expect(screen.getByRole('heading', { name: '本轮练习回顾' })).toHaveFocus()
    expect(screen.queryByRole('button', { name: '复练成交额口径' })).toBeNull()
    expect(readGmvWorkspace).toHaveBeenCalledTimes(1)
  })

  it('只有首版时完成三题，并能回到普通模拟面试', async () => {
    vi.mocked(readGmvWorkspace).mockResolvedValue(publishedWorkspace(false))
    page()
    await screen.findByText('第 1 / 3 题')

    for (let index = 0; index < 3; index += 1) {
      reveal()
      assess()
    }
    expect(screen.getByRole('heading', { name: '本轮练习回顾' })).toBeInTheDocument()
    expect(screen.queryByText('次日补数重发')).toBeNull()
    fireEvent.click(screen.getByRole('link', { name: '普通模拟面试' }))
    expect(screen.getByRole('heading', { name: '模拟面试' })).toBeInTheDocument()
    expect(screen.getByText('普通面试会话')).toBeInTheDocument()
  })

  it('读取失败可以重试，未发布和已失效均需回实训发布', async () => {
    const workspace = publishedWorkspace(false)
    vi.mocked(readGmvWorkspace).mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ ...workspace, published: undefined })
      .mockResolvedValueOnce({ ...workspace, published: { ...workspace.published!, stale: true } })
    page()

    expect(await screen.findByRole('alert')).toHaveTextContent('无法读取你的日报')
    fireEvent.click(screen.getByRole('button', { name: '重新加载' }))
    expect(await screen.findByText('还没有可用于面试的日报')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '前往成交日报实训' })).toHaveAttribute('href', '/development/training/gmv')
    fireEvent.click(screen.getByRole('button', { name: '重新读取日报' }))
    expect(await screen.findByText('上次发布的日报已失效')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '答完了，查看要点' })).toBeNull()
  })

  it('换账号时清空当前答案并忽略前一个账号迟到的结果', async () => {
    const workspace = publishedWorkspace(false)
    let resolveOld!: (value: GmvWorkspace) => void
    vi.mocked(readGmvWorkspace).mockResolvedValueOnce(workspace)
      .mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve }))
      .mockResolvedValueOnce({ ...workspace, published: undefined })
    page()

    const input = await screen.findByRole('textbox', { name: '口述提纲（可选）' })
    fireEvent.change(input, { target: { value: '第一位学员的提纲' } })
    act(() => signIn(2))
    expect(screen.queryByRole('textbox')).toBeNull()
    const pending = vi.mocked(readGmvWorkspace).mock.calls[1][0]
    act(() => signIn(3))
    expect(pending?.aborted).toBe(true)
    expect(await screen.findByText('还没有可用于面试的日报')).toBeInTheDocument()
    await act(async () => { resolveOld(workspace) })
    expect(screen.getByText('还没有可用于面试的日报')).toBeInTheDocument()
    expect(screen.queryByText('第一位学员的提纲')).toBeNull()
  })
})
