import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { App as AntdApp } from 'antd'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '@/api/learning'
import LearningLabPage from './lab'

vi.mock('@/api/learning', () => ({
  chatWithTutor: vi.fn(),
  getLab: vi.fn(),
  getSubmission: vi.fn(),
  getTutorHistory: vi.fn(),
  listSubmissions: vi.fn(),
  requestHint: vi.fn(),
  resetLab: vi.fn(),
  startLab: vi.fn(),
  submitLab: vi.fn()
}))

// BasicLayout remounts the page when the path changes, but not for a query change.
function LabRoute() {
  const { pathname } = useLocation()
  return <LearningLabPage key={pathname} />
}

function page(path = '/learning/labs/l1-sales') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AntdApp>
        <Routes>
          <Route path="/learning/labs/:code" element={<LabRoute />} />
          <Route path="/learning" element={<h1>岗位实训列表</h1>} />
          <Route path="/learning/course/metrics" element={<h1>支付成功率教材</h1>} />
          <Route path="/learning/projects/:code" element={<h1>实战项目详情</h1>} />
        </Routes>
      </AntdApp>
    </MemoryRouter>
  )
}

const baseLab: api.LabDetail = {
  code: 'l1-sales', title: '销售查询', level: 'L1', difficulty: 'easy', taskType: 'SQL',
  summary: '统计有效订单', objective: '只输出有效订单的金额',
  steps: [], tableRefs: ['teach.orders_raw'], starterSql: 'SELECT order_id FROM orders_raw',
  passScore: 60, estimatedMinutes: 15, version: 1, rubric: [],
  sandboxSchema: 'sb_u1', sandboxActive: true, passed: false, lastStatus: 'not_started',
  datasetRefs: ['teach.orders_raw@1'],
  datasets: [{
    code: 'teach.orders_raw', version: 1, tableName: 'teach.orders_raw', rowCount: 26,
    license: 'internal-training', source: 'synthetic', piiReviewed: true
  }]
}

describe('learning lab request state', () => {
  beforeEach(() => vi.clearAllMocks())

  it('returns to the originating textbook chapter from a course practice', async () => {
    vi.mocked(api.getLab).mockResolvedValue({ ...baseLab, code: 'da-l1-01' })
    vi.mocked(api.listSubmissions).mockResolvedValue([])
    page('/learning/labs/da-l1-01?lesson=metrics')

    fireEvent.click(await screen.findByRole('button', { name: /返回课程章节/ }))
    expect(screen.getByRole('heading', { name: '支付成功率教材' })).toBeInTheDocument()
  })

  it('offers the matching textbook even when the exercise is opened outside the course', async () => {
    vi.mocked(api.getLab).mockResolvedValue({ ...baseLab, code: 'da-l1-01' })
    vi.mocked(api.listSubmissions).mockResolvedValue([])
    page('/learning/labs/da-l1-01')

    expect(await screen.findByRole('link', { name: '支付成功率与经营分析' }))
      .toHaveAttribute('href', '/learning/course/metrics')
    expect(screen.getByRole('button', { name: /返回岗位实训/ })).toBeInTheDocument()
  })

  it('keeps a cross-role exercise attached to the original role and offers a concrete self-check', async () => {
    vi.mocked(api.getLab).mockResolvedValue({ ...baseLab, code: 'dg-l2-02', nextLabCode: 'dg-l2-03' })
    vi.mocked(api.listSubmissions).mockResolvedValue([])
    vi.mocked(api.submitLab).mockResolvedValue({
      id: 4, labCode: 'dg-l2-02', attempt: 1, status: 'graded', passed: true,
      result: { score: 100, passed: true, summary: '已核对', items: [], sampleColumns: [], sampleRows: [], hints: [] }
    })
    page('/learning/labs/dg-l2-02?elective=de-basic')
    expect(await screen.findByText('跨岗位选练')).toBeInTheDocument()
    expect(screen.getByText('动手核对')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /提交判分/ }))
    const result = await screen.findByRole('region', { name: '判分结果' })
    expect(within(result).queryByRole('button', { name: /下一题/ })).toBeNull()
    fireEvent.click(within(result).getByRole('button', { name: '返回岗位实训' }))
    expect(await screen.findByRole('heading', { name: '岗位实训列表' })).toBeInTheDocument()
  })

  it('saves the optional check and reads submission details on demand without replacing the current SQL', async () => {
    const record = { id: 7, labCode: baseLab.code, attempt: 2, status: 'graded', score: 88, passed: true }
    vi.mocked(api.getLab).mockResolvedValue(baseLab)
    vi.mocked(api.listSubmissions).mockResolvedValue([record])
    vi.mocked(api.submitLab).mockResolvedValue(record)
    vi.mocked(api.getSubmission).mockResolvedValue({ ...record, notes: '按门店核对过', sql: 'SELECT 1' })
    page()
    fireEvent.click(await screen.findByText('写下核对说明（选填）'))
    fireEvent.change(screen.getByLabelText('我的核对说明'), { target: { value: '  按门店核对过 ' } })
    fireEvent.click(screen.getByRole('button', { name: /提交判分/ }))
    await waitFor(() => expect(api.submitLab).toHaveBeenCalledWith(baseLab.code, baseLab.starterSql, '按门店核对过'))
    expect(api.getSubmission).not.toHaveBeenCalled()
    fireEvent.click(await screen.findByRole('button', { name: '查看记录' }))
    expect(await screen.findByText('SELECT 1')).toBeInTheDocument()
    expect(api.getSubmission).toHaveBeenCalledWith(7)
    expect(within(screen.getByRole('dialog')).getByText('按门店核对过')).toBeInTheDocument()
    expect(screen.getByLabelText('练习 SQL')).toHaveValue(baseLab.starterSql)
  })

  it('returns a project exercise to its own project', async () => {
    vi.mocked(api.getLab).mockResolvedValue({ ...baseLab, code: 'dg-l1-03', projectCode: 'proj-quality' })
    vi.mocked(api.listSubmissions).mockResolvedValue([])
    page('/learning/labs/dg-l1-03?project=proj-quality&lesson=quality')

    fireEvent.click(await screen.findByRole('button', { name: /返回实战项目/ }))
    expect(screen.getByRole('heading', { name: '实战项目详情' })).toBeInTheDocument()
  })

  it('shows a retryable error instead of "task not found" when loading fails', async () => {
    vi.mocked(api.getLab).mockRejectedValue(new Error('learning service down'))
    vi.mocked(api.listSubmissions).mockRejectedValue(new Error('learning service down'))
    page()

    expect(await screen.findByRole('alert')).toHaveTextContent('任务加载失败')
    expect(screen.queryByText('任务不存在或尚未发布')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /重新加载/ }))
    await waitFor(() => expect(api.getLab).toHaveBeenCalledTimes(2))
  })
  it('explains a missing lab from the service message', async () => {
    const missing = Object.assign(new Error('bad request'), {
      response: { status: 400, data: { message: '实验任务不存在：not-a-lab' } }
    })
    vi.mocked(api.getLab).mockRejectedValue(missing)
    vi.mocked(api.listSubmissions).mockRejectedValue(missing)
    page()

    expect(await screen.findByRole('alert')).toHaveTextContent('任务不存在或已下线')
  })
  it('shows the graded result after submitting the starter SQL', async () => {
    vi.mocked(api.getLab).mockResolvedValue({
      code: 'l1-sales', title: '销售查询', level: 'L1', difficulty: 'easy', taskType: 'SQL',
      summary: '统计有效订单', objective: '只输出有效订单的金额',
      steps: [], tableRefs: ['teach.orders_raw'], starterSql: 'SELECT order_id FROM orders_raw',
      passScore: 60, estimatedMinutes: 15, version: 1, rubric: [],
      sandboxSchema: 'sb_u1', sandboxActive: true, passed: false, lastStatus: 'not_started',
      datasetRefs: ['teach.orders_raw@1'],
      datasets: [{
        code: 'teach.orders_raw', version: 1, tableName: 'teach.orders_raw', rowCount: 26,
        license: 'internal-training', source: 'synthetic', piiReviewed: true
      }],
      nextLabCode: 'l1-sales-2', nextLabTitle: '热销品类',
      prevLabCode: 'l1-sales-0', prevLabTitle: '基础查询', labPosition: 2, labTotal: 3
    })
    vi.mocked(api.listSubmissions).mockResolvedValue([])
    vi.mocked(api.submitLab).mockResolvedValue({
      id: 1, labCode: 'l1-sales', attempt: 1, status: 'graded', score: 86, passed: true,
      gradedAt: '2026-11-17T10:00:00Z',
      result: { score: 86, passed: true, summary: '结果与标准答案一致', items: [],
        sampleColumns: [], sampleRows: [], hints: [] }
    })
    page()

    expect(await screen.findByText('销售查询')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /提交判分/ }))

    expect(await screen.findByText(/得分 86 · 已通过/)).toBeInTheDocument()
    expect(screen.getByText('结果与标准答案一致')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /下一题：热销品类/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /上一题：基础查询/ })).toBeInTheDocument()
    expect(screen.getByText('第 2 / 3 题')).toBeInTheDocument()
  })
  it('returns to the task list from the passing result on the last lab', async () => {
    vi.mocked(api.getLab).mockResolvedValue({ ...baseLab, passed: false })
    vi.mocked(api.listSubmissions).mockResolvedValue([])
    vi.mocked(api.submitLab).mockResolvedValue({
      id: 2, labCode: 'l1-sales', attempt: 1, status: 'graded', score: 100, passed: true,
      gradedAt: '2026-11-17T10:05:00Z',
      result: { score: 100, passed: true, summary: '结果与标准答案一致', items: [],
        sampleColumns: [], sampleRows: [], hints: [] }
    })
    page()

    fireEvent.click(await screen.findByRole('button', { name: /提交判分/ }))

    const result = await screen.findByRole('region', { name: '判分结果' })
    fireEvent.click(within(result).getByRole('button', { name: '返回岗位实训' }))
    expect(await screen.findByRole('heading', { name: '岗位实训列表' })).toBeInTheDocument()
  })
  it('keeps SQL editable when the submission history fails and retries only the history', async () => {
    vi.mocked(api.getLab).mockResolvedValue(baseLab)
    vi.mocked(api.listSubmissions).mockRejectedValueOnce(new Error('history unavailable'))
      .mockResolvedValueOnce([{ id: 5, labCode: baseLab.code, attempt: 3, status: 'graded', score: 80, passed: true }])
    page()

    const editor = await screen.findByRole('textbox', { name: '练习 SQL' })
    fireEvent.change(editor, { target: { value: 'SELECT amount FROM orders_raw' } })
    expect(screen.queryByText('还没有提交记录。')).not.toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: '重试读取记录' }))
    expect(await screen.findByText('第 3 次')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: '练习 SQL' })).toHaveValue('SELECT amount FROM orders_raw')
    expect(api.getLab).toHaveBeenCalledTimes(1)
    expect(api.listSubmissions).toHaveBeenCalledTimes(2)
  })
  it('opens the next lab with its own starter SQL and clears the previous feedback', async () => {
    vi.mocked(api.getLab).mockImplementation(async (code) => code === 'l1-sales'
      ? { ...baseLab, nextLabCode: 'l1-sales-2', nextLabTitle: '热销品类' }
      : { ...baseLab, code, title: '热销品类', starterSql: 'SELECT category FROM products' })
    vi.mocked(api.listSubmissions).mockResolvedValue([])
    vi.mocked(api.requestHint).mockResolvedValue({ level: 1, title: '订单提示', message: '核对订单状态', lastHint: false })
    vi.mocked(api.submitLab).mockResolvedValue({
      id: 3, labCode: 'l1-sales', attempt: 1, status: 'graded', score: 100, passed: true,
      result: { score: 100, passed: true, summary: '订单查询已通过', items: [],
        sampleColumns: [], sampleRows: [], hints: [] }
    })
    page()

    fireEvent.change(await screen.findByRole('textbox', { name: '练习 SQL' }), { target: { value: 'SELECT amount FROM orders_raw' } })
    fireEvent.click(screen.getByRole('button', { name: /获取提示/ }))
    expect(await screen.findByText('核对订单状态')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /提交判分/ }))
    fireEvent.click(await screen.findByRole('button', { name: /下一题：热销品类/ }))

    expect(await screen.findByText('热销品类', { selector: 'h1' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: '练习 SQL' })).toHaveValue('SELECT category FROM products')
    expect(screen.queryByRole('region', { name: '判分结果' })).not.toBeInTheDocument()
    expect(screen.queryByText('核对订单状态')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /提交判分/ }))
    await waitFor(() => expect(api.submitLab).toHaveBeenLastCalledWith('l1-sales-2', 'SELECT category FROM products'))
  })
  it('renders the rule hint returned by the service', async () => {
    vi.mocked(api.getLab).mockResolvedValue({
      ...baseLab,
      steps: [{ title: '看订单状态', detail: '先核对哪些状态算有效订单。' }]
    })
    vi.mocked(api.listSubmissions).mockResolvedValue([])
    vi.mocked(api.requestHint).mockResolvedValue({ level: 1, title: '方向提示', message: '先确认过滤条件', lastHint: false })
    page()

    const prompt = await screen.findByRole('region', { name: '题目要求' })
    expect(within(prompt).getByText('只输出有效订单的金额')).toBeVisible()
    expect(within(prompt).queryByText('先核对哪些状态算有效订单。')).not.toBeInTheDocument()
    fireEvent.click(within(prompt).getByRole('button', { name: /解题提示/ }))
    expect(within(prompt).getByText('先核对哪些状态算有效订单。')).toBeVisible()
    fireEvent.click(await screen.findByRole('button', { name: /获取提示/ }))
    expect(await screen.findByText('先确认过滤条件')).toBeInTheDocument()
  })

  it('marks the tutor reply as rule-based when the model is unavailable', async () => {
    vi.mocked(api.getLab).mockResolvedValue(baseLab)
    vi.mocked(api.listSubmissions).mockResolvedValue([])
    vi.mocked(api.getTutorHistory).mockResolvedValue([])
    vi.mocked(api.chatWithTutor).mockResolvedValue({
      reply: '规则导师回答', model: 'rule-based', fallback: true,
      history: [
        { role: 'user', content: '为什么行数偏多' },
        { role: 'assistant', content: '规则导师回答', model: 'rule-based' }
      ]
    })
    page()

    fireEvent.click(await screen.findByRole('button', { name: /AI 导师/ }))
    fireEvent.change(screen.getByPlaceholderText('描述你卡住的地方，或粘贴报错信息'), { target: { value: '为什么行数偏多' } })
    fireEvent.click(screen.getByRole('button', { name: /发\s*送/ }))

    expect(await screen.findByText('规则导师回答')).toBeInTheDocument()
    expect(screen.getByText('规则导师（未配置大模型）')).toBeInTheDocument()
  })
  it('shows grading hints when the submission does not pass', async () => {
    vi.mocked(api.getLab).mockResolvedValue({ ...baseLab, code: 'da-l1-01' })
    vi.mocked(api.listSubmissions).mockResolvedValue([])
    vi.mocked(api.submitLab).mockResolvedValue({
      id: 2, labCode: 'da-l1-01', attempt: 1, status: 'graded', score: 40, passed: false,
      gradedAt: '2026-11-17T10:00:00Z',
      result: { score: 40, passed: false, summary: '结果与标准答案不一致', items: [],
        sampleColumns: [], sampleRows: [], hints: ['先确认过滤条件'] }
    })
    page('/learning/labs/da-l1-01?lesson=metrics')

    fireEvent.click(await screen.findByRole('button', { name: /提交判分/ }))

    expect(await screen.findByText(/得分 40 · 未通过/)).toBeInTheDocument()
    expect(screen.getByText('先确认过滤条件')).toBeInTheDocument()
    const result = screen.getByRole('region', { name: '判分结果' })
    fireEvent.click(within(result).getByRole('link', { name: '复习教材 · 支付成功率与经营分析' }))
    expect(await screen.findByRole('heading', { name: '支付成功率教材' })).toBeInTheDocument()
  })
  it('marks write tasks and shows the reset warning', async () => {
    vi.mocked(api.getLab).mockResolvedValue({ ...baseLab, code: 'de-l2-08', taskType: 'SQL_WRITE', title: '写任务示例' })
    vi.mocked(api.listSubmissions).mockResolvedValue([])
    page()

    expect(await screen.findByText('写任务示例')).toBeInTheDocument()
    expect(screen.getByText('写任务')).toBeInTheDocument()
    expect(screen.getByText(/写任务：只允许单条 INSERT \/ UPDATE \/ DELETE/)).toBeInTheDocument()
  })
})
