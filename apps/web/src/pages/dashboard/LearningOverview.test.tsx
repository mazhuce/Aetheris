import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import LearningOverview from './LearningOverview'
import { resetAuthState, setAuthenticated } from '@/auth/authState'
import {
  getCourseProgress,
  getLearningPath,
  getProgress,
  listLearningPaths,
  listProjects,
  type LearningPathDetail
} from '@/api/learning'

vi.mock('@/api/learning', () => ({
  getCourseProgress: vi.fn(),
  listLearningPaths: vi.fn(),
  getProgress: vi.fn(),
  listProjects: vi.fn(),
  getLearningPath: vi.fn()
}))

const mocked = {
  getCourseProgress: vi.mocked(getCourseProgress),
  listLearningPaths: vi.mocked(listLearningPaths),
  getProgress: vi.mocked(getProgress),
  listProjects: vi.mocked(listProjects),
  getLearningPath: vi.mocked(getLearningPath)
}

function showOverview() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Routes>
          <Route path="/" element={<LearningOverview />} />
          <Route path="/learning/labs/da-1" element={<div>分析题工作区</div>} />
          <Route path="/learning/course/grain" element={<div>已打开粒度章节</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  )
}

const analysisPath = {
  code: 'da-basic', title: '数据分析师入门', level: 'L1', version: 1,
  estimatedHours: 4, labCount: 1, completedLabs: 0, progressPercent: 0
}
const analysisDetail: LearningPathDetail = {
  ...analysisPath, skills: [], modules: [{
    code: 'da', title: '分析', level: 'L1', labs: [
      { code: 'da-1', title: '按天算支付成功率', level: 'L1', difficulty: 'easy', estimatedMinutes: 15,
        orderNo: 1, status: 'not_started', passed: false }
    ]
  }]
}

describe('LearningOverview', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    localStorage.clear()
    resetAuthState()
    setAuthenticated({ id: 7, username: 'learner', role: 'viewer', accessVersion: 1, permissionVersion: 1 })
    localStorage.setItem('aetheris.learning.activePath.learner', 'de-basic')
    mocked.getCourseProgress.mockResolvedValue({ lastLessonId: null, lessons: [] })
    mocked.listLearningPaths.mockResolvedValue([{
      code: 'de-basic', title: '数据开发工程师入门', level: 'L1', version: 1,
      estimatedHours: 8, labCount: 15, completedLabs: 6, progressPercent: 40
    }])
    mocked.getProgress.mockResolvedValue({
      completed: 6, total: 15, percent: 40, averageScore: 88, skills: [],
      credentials: [{ id: 1, type: 'PATH_COMPLETION', title: '结业证明', issuedAt: '2026-01-01' }]
    })
    mocked.listProjects.mockResolvedValue([])
    mocked.getLearningPath.mockResolvedValue({
      code: 'de-basic', title: '数据开发工程师入门', level: 'L1', estimatedHours: 8, skills: [],
      modules: [{
        code: 'de-m1', title: 'L1 · SQL 基础', level: 'L1',
        labs: [
          { code: 'de-l1-01', title: 'SQL 基础', level: 'L1', difficulty: 'easy', estimatedMinutes: 20, orderNo: 1, status: 'passed', passed: true, bestScore: 100 },
          { code: 'de-l1-02', title: '下一步聚合', level: 'L1', difficulty: 'easy', estimatedMinutes: 20, orderNo: 2, status: 'not_started', passed: false }
        ]
      }]
    })
  })

  it('三道对照练习全通过后，首页仍能继续未发布的日报', async () => {
    mocked.listProjects.mockResolvedValue([
      { code: 'proj-gmv', title: '成交日报', level: 'L2', labCount: 3, passedLabs: 3, deliverables: [], workspaceStep: 'store' },
      { code: 'proj-quality-production', title: '质量检查', level: 'L3', labCount: 2, passedLabs: 0, deliverables: [] }
    ])
    showOverview()
    expect(await screen.findByText('数据工作区 · 下一步 · 汇总门店')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '继续项目' })).toBeInTheDocument()
  })

  it('展示任务进度、凭证与下一题入口', async () => {
    showOverview()

    expect(await screen.findByText('6/15')).toBeInTheDocument()
    expect(screen.getByText('88')).toBeInTheDocument()
    expect(screen.getByText('1')).toBeInTheDocument()
    expect(await screen.findByText('下一步聚合')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /继续学习/ })).toBeInTheDocument()
  })

  it('完成后保留已选岗位，学员主动切换才进入另一岗位', async () => {
    mocked.listLearningPaths.mockResolvedValue([
      { ...analysisPath, code: 'de-basic', title: '已学完的路径', completedLabs: 1, progressPercent: 100 },
      analysisPath
    ])
    const original = await mocked.getLearningPath('de-basic')
    mocked.getLearningPath.mockResolvedValueOnce({
      ...original, modules: original.modules.map((item) => ({ ...item, labs: item.labs.filter((lab) => lab.passed) }))
    }).mockResolvedValue(analysisDetail)
    showOverview()
    expect(await screen.findByText('这条路径的任务已全部通过')).toBeInTheDocument()
    expect(localStorage.getItem('aetheris.learning.activePath.learner')).toBe('de-basic')
    fireEvent.click(screen.getByRole('button', { name: /数据分析师入门/ }))
    expect(await screen.findByText('按天算支付成功率')).toBeInTheDocument()
    expect(mocked.getLearningPath).toHaveBeenCalledWith('da-basic')
    fireEvent.click(screen.getByRole('button', { name: /开始实训/ }))
    expect(await screen.findByText('分析题工作区')).toBeInTheDocument()
    expect(localStorage.getItem('aetheris.learning.activePath.learner')).toBe('da-basic')
  })

  it('切岗后展示该岗位教材，保留全书阅读位置', async () => {
    const paths = await mocked.listLearningPaths()
    mocked.listLearningPaths.mockResolvedValue([...paths, analysisPath])
    mocked.getCourseProgress.mockResolvedValue({
      lastLessonId: 'warehouse', lessons: [{ lessonId: 'warehouse', read: true, selfCheckPassed: false }]
    })
    showOverview()
    expect(await screen.findByText('数仓分层与订单清洗')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /数据分析师入门/ }))
    expect(await screen.findByText('支付成功率与经营分析')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /数据开发工程师入门/ }))
    expect(await screen.findByText('数仓分层与订单清洗')).toBeInTheDocument()
  })

  it('路径切换时旧请求晚返回也不会覆盖当前题目', async () => {
    const paths = await mocked.listLearningPaths()
    const original = await mocked.getLearningPath('de-basic')
    mocked.listLearningPaths.mockResolvedValue([...paths, analysisPath])
    let finish!: (value: LearningPathDetail) => void
    const pending = new Promise<LearningPathDetail>((resolve) => { finish = resolve })
    mocked.getLearningPath.mockImplementation((code) => code === 'de-basic' ? pending : Promise.resolve(analysisDetail))
    showOverview()
    fireEvent.click(await screen.findByRole('button', { name: /数据分析师入门/ }))
    expect(await screen.findByText('按天算支付成功率')).toBeInTheDocument()
    await act(async () => { finish(original); await pending })
    expect(screen.queryByText('下一步聚合')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /数据分析师入门/ })).toHaveAttribute('aria-pressed', 'true')
    expect(localStorage.getItem('aetheris.learning.activePath.learner')).toBe('da-basic')
  })

  it('题目请求失败保留进度，可就地重试，不显示已完成', async () => {
    mocked.getLearningPath.mockRejectedValueOnce(new Error('offline'))
    showOverview()
    expect(await screen.findByRole('alert')).toHaveTextContent('实训任务加载失败')
    expect(screen.getByText('6/15')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /重新加载/ }))
    expect(await screen.findByText('下一步聚合')).toBeInTheDocument()
    expect(mocked.listLearningPaths).toHaveBeenCalledTimes(1)
  })

  it('全局进度加载失败时仍可继续做题与阅读，并可单独重试', async () => {
    mocked.getProgress.mockRejectedValueOnce(new Error('offline'))
    mocked.getCourseProgress.mockResolvedValue({
      lastLessonId: 'grain', lessons: [{ lessonId: 'grain', read: true, selfCheckPassed: false }]
    })
    showOverview()
    expect(await screen.findByText('下一步聚合')).toBeInTheDocument()
    expect(await screen.findByText('数据粒度与多表关联')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /重新加载/ }))
    await waitFor(() => expect(screen.getByText('6/15')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /继续阅读/ }))
    expect(await screen.findByText('已打开粒度章节')).toBeInTheDocument()
  })
})
