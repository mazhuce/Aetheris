import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GmvWorkspace } from '@/api/gmvWorkspace'
import { getProject, type ProjectDetail } from '@/api/learning'
import { setAuthenticated } from '@/auth/authState'
import LearningProjectPage from './project'
import { projectBriefs } from './projectBriefs'
import { reconcile } from './orderReconciliation'
import ProjectHandover, { buildHandoverMarkdown } from './ProjectHandover'

vi.mock('@/api/learning', () => ({ getProject: vi.fn() }))

vi.mock('@/api/gmvWorkspace', () => ({
  readGmvWorkspace: vi.fn(async () => ({
    revision: 0, dt: '2026-08-01', late: false, raw: { columns: [], rows: [], truncated: false }, stages: {}
  })),
  runGmvCommand: vi.fn()
}))

const project: ProjectDetail = {
  code: 'proj-gmv', title: '从原始订单做到成交日报', level: 'L2', scenario: '核对明细和日报',
  deliverables: ['每日成交额'],
  labs: ['de-l2-03', 'de-l2-05', 'de-l2-06'].map((code, i) => ({
    code, title: ['清洗订单', '门店销售', '每日成交额变动'][i], level: 'L2', difficulty: 'normal',
    orderNo: i + 1, estimatedMinutes: 25, passed: i === 0, status: i === 0 ? 'passed' : 'not_started'
  }))
}

function Destination() {
  const { pathname, search } = useLocation()
  return <output>{pathname}{search}</output>
}

function page(code = 'proj-gmv?lesson=warehouse') {
  return render(
    <MemoryRouter initialEntries={[`/learning/projects/${code}`]}>
      <Routes>
        <Route path="/learning/projects/:code" element={<LearningProjectPage />} />
        <Route path="*" element={<Destination />} />
      </Routes>
    </MemoryRouter>
  )
}

beforeEach(() => {
  vi.mocked(getProject).mockReset().mockResolvedValue(project)
})

afterEach(() => {
  sessionStorage.clear()
  vi.unstubAllGlobals()
})

describe('项目详情', () => {
  it('给八个教学项目提供工作请求、交付物和自检', () => {
    expect(Object.keys(projectBriefs).sort()).toEqual([
      'proj-analysis-report', 'proj-asset-operations', 'proj-gmv', 'proj-lineage',
      'proj-metric-report', 'proj-order-analytics', 'proj-quality', 'proj-quality-production'
    ])
    for (const brief of Object.values(projectBriefs)) {
      expect(brief.request).toBeTruthy()
      expect(brief.deliverable).toBeTruthy()
      expect(brief.checks.length).toBeGreaterThan(0)
    }
  })

  it('区分清洗和复现旧报表，在交接时要求逐单核对，保留项目和教材来源', async () => {
    vi.mocked(getProject).mockResolvedValueOnce({
      ...project, labs: [project.labs[1], project.labs[2], project.labs[0]]
    })
    setAuthenticated({ id: 7, username: 'student', role: 'viewer', permissionVersion: 1, accessVersion: 2 })
    page()
    const requirements = await screen.findByRole('region', { name: '项目要求' })
    expect(requirements).toHaveTextContent('2026-08-01')
    expect(requirements).toHaveTextContent('旧日报减去清洗后合计')
    expect(within(requirements).getByRole('link', { name: /查一天的订单金额/ })).toHaveAttribute('target', '_blank')
    const exercises = screen.getByRole('region', { name: '项目题目' })
    expect(screen.getByText('练习通过 1/3')).toBeInTheDocument()
    expect(within(exercises).getAllByRole('listitem')[0]).toHaveTextContent('清洗订单')
    expect(exercises).toHaveTextContent('不会自动传给下一题')
    expect(exercises).toHaveTextContent('不按订单号去重')
    expect(exercises).toHaveTextContent('复现旧日报')
    expect(document.body).not.toHaveTextContent(/932\.40|534\.40|1001|398\.00/)
    expect(screen.getByRole('region', { name: '工作交接单' })).toHaveTextContent('需人工复核')
    fireEvent.change(screen.getByLabelText('给同事的结论'), { target: { value: '先查门店汇总' } })
    expect(sessionStorage.length).toBe(1)
    fireEvent.click(screen.getByRole('button', { name: /回看练习/ }))
    expect(screen.getByText('/learning/labs/de-l2-03?project=proj-gmv&lesson=warehouse')).toBeInTheDocument()
  })

  it('从教材进入工作区保留返回路径，模拟发布和独立练习分别统计', async () => {
    page()
    expect(await screen.findByText('下一步 · 清洗订单')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /进阶选练/ })).toHaveAttribute('href', '/development/training/gmv?scenario=multi-day&lesson=warehouse')
    expect(screen.getByText('练习通过 1/3')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '进入数据工作区' }))
    expect(screen.getByText('/development/training/gmv?lesson=warehouse')).toBeInTheDocument()
  })

  it('交接单可附上校验过的三步 SQL，过期时只保留旧发布提示', () => {
    const record = {
      revision: 4, at: '2026-08-04T00:00:00Z', stale: false, sql: 'SELECT dt FROM gmv_store',
      result: { columns: ['dt', 'order_count', 'gmv'], rows: [['2026-08-01', '3', '335.4']], truncated: false }
    }
    const state: GmvWorkspace = {
      revision: 4, dt: '2026-08-01', late: true, raw: record.result, published: record,
      firstIssue: {
        at: record.at, daily: { ...record.result, rows: [['2026-08-01', '3', '534.4']] },
        orders: { columns: ['dt', 'order_id', 'shop_id', 'amount'], rows: [['2026-08-01', '1001', '9001', '398']], truncated: false }
      },
      stages: { clean: {
        ...record, sql: 'SELECT dt FROM gmv_raw',
        result: { columns: ['dt', 'order_id', 'shop_id', 'amount'], rows: [['2026-08-01', '1001', '9001', '199']], truncated: false }
      }, store: { ...record, sql: 'SELECT dt FROM gmv_clean' }, daily: record }
    }
    const draft = { conclusion: '', evidence: '', followup: '' }
    const report = buildHandoverMarkdown(project, draft, state)
    expect(report).toContain('首版 534.40 元 → 更正后 335.40 元，减少 199.00 元')
    expect(report).toContain('订单 1001 · 门店 9001 · 398.00 元 → 199.00 元')
    expect(report).toContain('gmv_clean → gmv_store')
    expect(report).not.toContain('SELECT')
    expect(buildHandoverMarkdown(project, draft, state, true).match(/SELECT dt/g)).toHaveLength(3)
    const stale = buildHandoverMarkdown(project, draft, { ...state, published: { ...record, stale: true } }, true)
    expect(stale).toContain('已过期')
    expect(stale).not.toMatch(/SELECT|gmv_clean|订单 1001/)
  })

  it('教材进入时能返回章节', async () => {
    page()
    fireEvent.click(await screen.findByRole('button', { name: /返回课程章节/ }))
    expect(screen.getByText('/learning/course/warehouse')).toBeInTheDocument()
  })

  it('加载失败后可重试，保留自定义项目要求，忽略不匹配的教材来源', async () => {
    vi.mocked(getProject).mockRejectedValueOnce(new Error('offline')).mockResolvedValue({
      ...project, code: 'custom', title: '分区核对', scenario: '检查到达时间', deliverables: ['迟到清单']
    })
    page('custom?lesson=warehouse')
    expect(await screen.findByRole('alert')).toHaveTextContent('项目加载失败')
    fireEvent.click(screen.getByRole('button', { name: /重新加载/ }))
    expect(await screen.findByText('检查到达时间')).toBeInTheDocument()
    expect(screen.getByText('迟到清单')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /返回实战项目/ }))
    expect(screen.getByText('/learning/projects')).toBeInTheDocument()
  })

  it('404 时不展示交接单', async () => {
    vi.mocked(getProject).mockRejectedValueOnce({ response: { status: 404 } })
    page()
    expect(await screen.findByRole('alert')).toHaveTextContent('项目不存在或尚未发布')
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })
})

describe('工作交接单', () => {
  it('金额按分核对，分别找出门店和逐单差异，不能将加总一致当成判分', () => {
    const values = { stores: '0.30', daily: '0.30', cleaned: '0.10', orders: '0.20' }
    expect(reconcile(values)).toContain('两处加总都对得上')
    expect(reconcile({ ...values, daily: '1.3' })).toContain('各店合计与旧日报对不上')
    expect(reconcile({ ...values, orders: '0.21' })).toContain('逐单差额还没对上')
    expect(reconcile({ ...values, cleaned: '0.123' })).toContain('最多保留两位小数')
    expect(reconcile({ ...values, cleaned: '0.50', orders: '-0.20' })).toContain('差额为 -0.20 元')
  })

  it('金额跟随交接草稿恢复，导出在学员填写部分', () => {
    const { rerender } = render(<ProjectHandover project={project} userId={1} />)
    fireEvent.click(screen.getByText('核对 8 月 1 日的金额（选填）'))
    fireEvent.change(screen.getByLabelText('旧日报'), { target: { value: '123.40' } })
    rerender(<ProjectHandover project={project} userId={2} />)
    expect(screen.getByLabelText('旧日报')).toHaveValue('')
    rerender(<ProjectHandover project={project} userId={1} />)
    expect(screen.getByLabelText('旧日报')).toHaveValue('123.40')
    const report = buildHandoverMarkdown(project, {
      conclusion: '', evidence: '', followup: '', amounts: { daily: '123.40', cleaned: '100' }
    })
    expect(report).toContain('差额为 23.40 元')
    expect(report.indexOf('123.40')).toBeGreaterThan(report.indexOf('## 学员填写'))
  })

  it('切换账号和项目时隔离草稿，匿名不持久化', () => {
    const { rerender } = render(<ProjectHandover project={project} userId={1} />)
    const field = () => screen.getByLabelText('核对过程和依据')
    fireEvent.change(field(), { target: { value: '第一份核对结果' } })
    rerender(<ProjectHandover project={project} userId={2} />)
    expect(field()).toHaveValue('')
    rerender(<ProjectHandover project={{ ...project, code: 'custom' }} userId={1} />)
    expect(field()).toHaveValue('')
    rerender(<ProjectHandover project={project} />)
    expect(field()).toHaveValue('')
    fireEvent.change(field(), { target: { value: '临时' } })
    expect(sessionStorage.length).toBe(1)
    rerender(<ProjectHandover project={project} userId={1} />)
    expect(field()).toHaveValue('第一份核对结果')
    fireEvent.change(field(), { target: { value: '' } })
    expect(sessionStorage.length).toBe(0)
  })

  it('存储异常时保留输入，导出 Markdown 后释放下载地址', () => {
    const createObjectURL = vi.fn(() => 'blob:local')
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
    render(<ProjectHandover project={project} userId={1} />)
    const download = screen.getByRole('button', { name: /导出 Markdown/ })
    expect(download).toBeDisabled()
    fireEvent.change(screen.getByLabelText('后续处理'), { target: { value: '重新计算' } })
    expect(screen.getByText(/无法更新本地草稿/)).toBeInTheDocument()
    expect(screen.getByLabelText('后续处理')).toHaveValue('重新计算')
    fireEvent.click(download)
    expect(createObjectURL).toHaveBeenCalledWith(expect.objectContaining({ type: 'text/markdown;charset=utf-8' }))
    expect(click).toHaveBeenCalledTimes(1)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:local')
  })

  it('导出时分开平台记录和学员自述，未写的留作待补充', () => {
    const md = buildHandoverMarkdown({ ...project, labs: project.labs.map((lab) => ({ ...lab, passed: true })) },
      { conclusion: '先和财务核对', evidence: '逐笔相加\n## 伪标题', followup: '' })
    expect(md).toContain('通过 3/3 道练习')
    expect(md).toContain('交接内容需人工复核')
    expect(md).toContain('## 学员填写')
    expect(md).toContain('    逐笔相加\n    ## 伪标题')
    expect(md).toContain('待补充')
    expect(md).not.toMatch(/项目已通过|已验收|已落表/)
  })
})
