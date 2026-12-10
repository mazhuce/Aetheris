import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getCourseProgress, getLearningPath, saveCourseProgress, type CourseProgressView } from '@/api/learning'
import { getAuthSnapshot, resetAuthState, setAuthenticated } from '@/auth/authState'
import LearningCoursePage from './course'
import { courseLessons, courseUnits } from './courseMap'

vi.mock('@/api/learning', () => ({
  getLearningPath: vi.fn(),
  getCourseProgress: vi.fn(),
  saveCourseProgress: vi.fn()
}))

function deferredProgress() {
  let resolve!: (value: CourseProgressView) => void
  const promise = new Promise<CourseProgressView>((complete) => { resolve = complete })
  return { promise, resolve }
}

function signIn(id: number) {
  setAuthenticated({ id, username: `learner-${id}`, role: 'viewer', accessVersion: 1, permissionVersion: 1 })
}

const noProgress: CourseProgressView = { lastLessonId: null, lessons: [] }

describe('course curriculum alignment', () => {
  it('gives each chapter a reading, a valid unit, ordered prerequisites and consistent task references', () => {
    const readings = import.meta.glob('./course-content/*.md', { eager: true, query: '?raw', import: 'default' })
    const seen = new Set<string>()
    const pathsByLab = new Map<string, string>()

    for (const unit of courseUnits) {
      expect(courseLessons.some((lesson) => lesson.unit === unit.id)).toBe(true)
    }
    for (const lesson of courseLessons) {
      expect(seen.has(lesson.id)).toBe(false)
      expect(readings[`./course-content/${lesson.id}.md`]).toEqual(expect.stringMatching(/\S/))
      expect(courseUnits.some((unit) => unit.id === lesson.unit)).toBe(true)
      expect(lesson.concepts).not.toHaveLength(0)
      expect(lesson.check.choices[lesson.check.answer]).toBeDefined()
      expect((lesson.prerequisites ?? []).every((id) => seen.has(id))).toBe(true)
      for (const exercise of lesson.practice) {
        const previous = pathsByLab.get(exercise.code)
        if (previous) expect(exercise.path).toBe(previous)
        pathsByLab.set(exercise.code, exercise.path)
      }
      seen.add(lesson.id)
    }
  })
})

function renderCourse(path = '/learning/course') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/learning/course/:lessonId?" element={<LearningCoursePage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  )
}

describe('course textbook', () => {
  beforeEach(() => {
    vi.mocked(getCourseProgress).mockReset().mockResolvedValue(noProgress)
    vi.mocked(saveCourseProgress).mockReset().mockResolvedValue(noProgress)
    vi.mocked(getLearningPath).mockReset()
    vi.mocked(getLearningPath).mockImplementation(async (path) => ({
      code: path,
      title: path,
      level: 'L1',
      estimatedHours: 1,
      skills: [],
      modules: [{
        code: 'sample',
        title: '实训',
        level: 'L1',
        labs: path === 'da-basic' ? [{
          code: 'da-l1-01', title: '按天算支付成功率', level: 'L1', difficulty: 'easy',
          estimatedMinutes: 15, orderNo: 1, status: 'passed', passed: true
        }] : []
      }]
    }))
  })
  afterEach(() => {
    cleanup()
    resetAuthState()
  })

  it('opens the first chapter and resets the self-check when changing chapters', () => {
    renderCourse()
    const outline = screen.getByRole('navigation', { name: '课程目录' })
    expect(within(outline).getAllByRole('link')).toHaveLength(courseLessons.length)
    expect(within(outline).getByRole('link', { name: courseLessons[0].title })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByText('先把业务需求翻译成查询')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('radio', { name: '3、3、2' }))
    fireEvent.click(screen.getByRole('button', { name: '检查答案' }))
    expect(screen.getByRole('alert')).toHaveTextContent('再核对一下')
    fireEvent.click(screen.getByRole('link', { name: /下一章 · 数据粒度/ }))

    expect(screen.getByText('先写出每张表的一行是什么')).toBeInTheDocument()
    expect(screen.queryByText('再核对一下')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '检查答案' })).toBeDisabled()
  })

  it('links only available tasks and keeps the originating chapter in the URL', async () => {
    renderCourse('/learning/course/metrics')

    const practice = await screen.findByRole('link', { name: /复习实训：按天算支付成功率/ })
    expect(practice).toHaveAttribute('href', '/learning/labs/da-l1-01?lesson=metrics')
    expect(screen.getByText('已通过')).toBeInTheDocument()
    expect(screen.getByText(/已通过 1 \/ 1 道可练实训/)).toBeInTheDocument()
    expect(screen.getByText('本章实训已通过 1 / 1')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /进入实训/ })).not.toBeInTheDocument()
    expect(screen.getAllByText('当前环境暂未开放').length).toBeGreaterThan(0)
  })

  it('points to the next available exercise after a passed one', async () => {
    vi.mocked(getLearningPath).mockResolvedValue({
      code: 'da-basic', title: '数据分析', level: 'L1', estimatedHours: 1, skills: [],
      modules: [{
        code: 'sample', title: '实训', level: 'L1', labs: [
          { code: 'da-l1-01', title: '按天算支付成功率', level: 'L1', difficulty: 'easy',
            estimatedMinutes: 15, orderNo: 1, status: 'passed', passed: true },
          { code: 'da-l1-04', title: '比较两种支付成功率', level: 'L1', difficulty: 'easy',
            estimatedMinutes: 15, orderNo: 2, status: 'not_started', passed: false }
        ]
      }]
    })
    renderCourse('/learning/course/metrics')

    expect(await screen.findByRole('link', { name: /先做这题：比较两种支付成功率/ }))
      .toHaveAttribute('href', '/learning/labs/da-l1-04?lesson=metrics')
  })

  it('finds teaching chapters by a system task code and keeps other chapters out of the results', () => {
    renderCourse()

    fireEvent.change(screen.getByRole('textbox', { name: '查找章节或知识点' }), {
      target: { value: 'DA-L1-04' }
    })
    const outline = screen.getByRole('navigation', { name: '课程目录' })
    expect(within(outline).getByRole('link', { name: '支付成功率与经营分析' })).toBeInTheDocument()
    expect(within(outline).queryByRole('link', { name: courseLessons[0].title })).not.toBeInTheDocument()

    fireEvent.change(screen.getByRole('textbox', { name: '查找章节或知识点' }), {
      target: { value: '查询不到的主题' }
    })
    expect(within(outline).getByText('未找到相关章节。')).toBeInTheDocument()
  })

  it('keeps the reading and interview content usable when the learning service fails', async () => {
    vi.mocked(getLearningPath).mockRejectedValue(new Error('unavailable'))
    renderCourse('/learning/course/quality')

    expect(await screen.findAllByRole('button', { name: '重试加载' })).not.toHaveLength(0)
    expect(screen.getByText('按订单对账')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /数据血缘和数据目录有什么区别/ }))
    expect(screen.getByText(/目录帮助找到资产/)).toBeVisible()
  })

  it('lets students compare the same payment at fixed cutoff and watermark rules', () => {
    renderCourse('/learning/course/realtime')

    const drill = within(screen.getByRole('region', { name: '支付流推演' }))
    fireEvent.click(drill.getByRole('button', { name: /定位检查点/ }))
    expect(drill.getByRole('status')).toHaveTextContent('已读 5 / 14 条')
    fireEvent.click(drill.getByRole('button', { name: '读取下一条投递' }))
    expect(drill.getByRole('status')).toHaveTextContent('PAY-105 留待回补')
    expect(drill.getByRole('row', { name: '10:00:00 165 225 60' })).toBeInTheDocument()

    fireEvent.click(drill.getByRole('radio', { name: '教学水位线' }))
    expect(drill.getByRole('status')).toHaveTextContent('PAY-105 在线入账')
    expect(drill.getByRole('row', { name: '10:00:00 225 225 0' })).toBeInTheDocument()

    fireEvent.click(drill.getByRole('button', { name: '从头读取' }))
    expect(drill.getByRole('status')).toHaveTextContent('已读 0 / 14 条')
  })

  it('offers the saved chapter on the course directory without recording a first chapter visit', async () => {
    signIn(21)
    const saved = deferredProgress()
    vi.mocked(getCourseProgress).mockReturnValue(saved.promise)
    renderCourse()

    expect(screen.getByText('先把业务需求翻译成查询')).toBeInTheDocument()
    await act(async () => saved.resolve({
      lastLessonId: 'realtime', lessons: [{ lessonId: 'realtime', read: true, selfCheckPassed: true }]
    }))
    const resume = await screen.findByRole('link', { name: /继续上次学习 · 实时数据与湖仓入门/ })
    expect(saveCourseProgress).not.toHaveBeenCalled()
    fireEvent.click(resume)
    expect(screen.getByRole('heading', { name: '实时数据与湖仓入门' })).toBeInTheDocument()
    await waitFor(() => expect(saveCourseProgress).toHaveBeenCalledWith('realtime', 'visit'))
  })

  it('persists reading and a correct self-check independently, and leaves the SQL pass count alone', async () => {
    signIn(21)
    const record = { lessonId: 'metrics', read: false, selfCheckPassed: false }
    vi.mocked(saveCourseProgress).mockImplementation(async (lessonId, action) => {
      expect(lessonId).toBe('metrics')
      if (action === 'read') record.read = true
      if (action === 'pass-check') record.selfCheckPassed = true
      return { lastLessonId: lessonId, lessons: [{ ...record }] }
    })
    renderCourse('/learning/course/metrics')

    fireEvent.click(screen.getByRole('button', { name: '标记本章已读' }))
    expect(await screen.findByRole('button', { name: '本章已读' })).toBeDisabled()
    expect(screen.getByText('教材已读 1 / 15 章')).toBeInTheDocument()
    expect(screen.getByText('自测已通过 0 / 15 章')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('radio', { name: '50.00%、50.00%' }))
    fireEvent.click(screen.getByRole('button', { name: '检查答案' }))
    expect(saveCourseProgress).not.toHaveBeenCalledWith('metrics', 'pass-check')
    fireEvent.click(screen.getByRole('radio', { name: '33.33%、50.00%' }))
    fireEvent.click(screen.getByRole('button', { name: '检查答案' }))
    expect(await screen.findByText('自测已通过 1 / 15 章')).toBeInTheDocument()
    expect(screen.getByText('本章实训已通过 1 / 1')).toBeInTheDocument()
  })

  it('queues rapid visits in page order and ignores a read response superseded by the saves', async () => {
    signIn(21)
    const oldRead = deferredProgress()
    const first = deferredProgress()
    vi.mocked(getCourseProgress).mockReturnValue(oldRead.promise)
    vi.mocked(saveCourseProgress).mockImplementation(async (id) =>
      id === 'sql' ? first.promise : { lastLessonId: id, lessons: [] }
    )
    renderCourse('/learning/course/sql')

    await waitFor(() => expect(saveCourseProgress).toHaveBeenCalledWith('sql', 'visit'))
    fireEvent.click(screen.getByRole('link', { name: /下一章 · 数据粒度/ }))
    expect(saveCourseProgress).toHaveBeenCalledTimes(1)
    await act(async () => first.resolve({ lastLessonId: 'sql', lessons: [] }))
    await waitFor(() => expect(saveCourseProgress).toHaveBeenLastCalledWith('grain', 'visit'))
    await act(async () => oldRead.resolve({ lastLessonId: 'portfolio', lessons: [
      { lessonId: 'portfolio', read: true, selfCheckPassed: true }
    ] }))
    expect(screen.getByText('教材已读 0 / 15 章')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '数据粒度与多表关联' })).toBeInTheDocument()
  })

  it('never applies an in-flight course save from a previous signed-in session', async () => {
    signIn(21)
    const firstGeneration = getAuthSnapshot().generation
    const previousSave = deferredProgress()
    vi.mocked(saveCourseProgress).mockImplementation(() => getAuthSnapshot().generation === firstGeneration
      ? previousSave.promise : Promise.resolve(noProgress))
    renderCourse('/learning/course/sql')
    await waitFor(() => expect(saveCourseProgress).toHaveBeenCalledTimes(1))

    await act(async () => signIn(22))
    await waitFor(() => expect(saveCourseProgress).toHaveBeenCalledTimes(2))
    await act(async () => previousSave.resolve({
      lastLessonId: 'sql', lessons: [{ lessonId: 'sql', read: true, selfCheckPassed: true }]
    }))
    expect(screen.getByText('教材已读 0 / 15 章')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '本章已读' })).not.toBeInTheDocument()
  })

  it('keeps the lesson readable when saving fails and retries the same self-check action', async () => {
    signIn(21)
    vi.mocked(saveCourseProgress).mockImplementation(async (id, action) => {
      if (action === 'pass-check') throw new Error('temporary outage')
      return { lastLessonId: id, lessons: [] }
    })
    renderCourse('/learning/course/metrics')
    fireEvent.click(screen.getByRole('radio', { name: '33.33%、50.00%' }))
    fireEvent.click(screen.getByRole('button', { name: '检查答案' }))

    expect(await screen.findByText('本次教材进度未同步')).toBeInTheDocument()
    expect(screen.getByText('回答正确')).toBeInTheDocument()
    expect(screen.getByText('自测已通过 0 / 15 章')).toBeInTheDocument()

    vi.mocked(saveCourseProgress).mockResolvedValue({
      lastLessonId: 'metrics', lessons: [{ lessonId: 'metrics', read: false, selfCheckPassed: true }]
    })
    fireEvent.click(screen.getByRole('button', { name: '重试保存' }))
    expect(await screen.findByText('自测已通过 1 / 15 章')).toBeInTheDocument()
    expect(saveCourseProgress).toHaveBeenLastCalledWith('metrics', 'pass-check')
  })
})
