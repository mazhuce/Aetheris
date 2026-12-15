import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import ReactMarkdown from 'react-markdown'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetAuthState, setAuthenticated } from '@/auth/authState'
import CoursePracticePage from './CoursePractice'
import { practiceQuestions } from './courseQuestions'
import { CourseCodeBlock } from './CourseSqlExample'
import { sqlExercises } from './courseSqlExercises'
import { previewCourseExample } from '@/api/courseExamples'

vi.mock('@/api/courseExamples', () => ({ previewCourseExample: vi.fn() }))

function login(id: number) {
  setAuthenticated({ id, username: 'learner-' + id, role: 'viewer', accessVersion: 1, permissionVersion: 1 })
}

function renderBank(params: string) {
  return render(<MemoryRouter initialEntries={['/learning/course/practice?' + params]}><CoursePracticePage /></MemoryRouter>)
}

function click(name: string | RegExp) {
  fireEvent.click(screen.getByRole('button', { name }))
}

describe('按章练习与个人错题', () => {
  beforeEach(() => { login(8201) })
  afterEach(() => {
    cleanup()
    localStorage.removeItem('aetheris.learning.review.v1.8201')
    resetAuthState()
    vi.restoreAllMocks()
  })

  it('错题可跨页面复习，独立答对移除，切换账号不会继承上一位学员的答卷', () => {
    const { unmount } = renderBank('lesson=sql-top')
    click(/开始练习/)
    const current = screen.getByRole('region', { name: '当前练习' })
    const q = practiceQuestions.find((q) => q.question === within(current).getByRole('heading', { level: 3 }).textContent)
    if (!q || q.kind !== 'choice') throw Error('未抽到选择题')
    expect(within(current).queryByText(q.feedback[q.answer])).toBeNull()
    fireEvent.click(within(current).getAllByRole('radio')[(q.answer + 1) % 3])
    click('提交答案')
    expect(screen.getByRole('status')).toHaveTextContent('已加入错题')
    expect(within(current).getByRole('link', { name: /查看讲义/ })).toHaveAttribute('href', '/learning/course/sql-top#' + q.anchor)
    unmount()

    renderBank('lesson=sql-top&scope=miss')
    click(/开始练习 · 1 题/)
    expect(screen.getByText(q.question)).toBeInTheDocument()
    act(() => login(8202))
    expect(screen.queryByText(q.question)).toBeNull()
    expect(screen.getByText('当前范围没有需要重练的题。')).toBeInTheDocument()
    act(() => login(8201))
    click(/开始练习 · 1 题/)
    fireEvent.click(screen.getByRole('radio', { name: q.choices[q.answer] }))
    click('提交答案')
    click('查看本轮结果')
    expect(screen.getByText('本轮答对 1 / 1 题')).toBeInTheDocument()
    click('重新选题')
    expect(screen.getByText('当前范围没有需要重练的题。')).toBeInTheDocument()
  })

  it('面试先说再对照，只有自评为需要复习的题才会进入重练', () => {
    renderBank('lesson=sql-top&mode=oral')
    click(/开始练习 · 3 题/)
    const first = screen.getByRole('heading', { level: 3 }).textContent!
    for (let n = 0; n < 3; n++) {
      expect(screen.queryByText('参考回答')).toBeNull()
      click('对照参考回答')
      expect(screen.getByText('参考回答')).toBeInTheDocument()
      click(n ? '能讲清楚' : '还要再练')
    }
    expect(screen.getByText('本轮自评能讲清楚 2 / 3 题')).toBeInTheDocument()
    click('重练本轮薄弱题')
    expect(screen.getByText(first)).toBeInTheDocument()
  })

  it('浏览器禁用存储时可做完本轮且不声称已保存', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
    renderBank('lesson=sql-top')
    click(/开始练习/)
    fireEvent.click(screen.getAllByRole('radio')[0])
    click('提交答案')
    expect(screen.getByText(/只在当前页面有效/)).toBeInTheDocument()
    click('下一题')
    expect(screen.getByText('单选 · 2 / 8')).toBeInTheDocument()
  })

  it('题面与示例各有一份草稿，运行出错或变换查看方式都不丢，限流显示重试时间', async () => {
    vi.mocked(previewCourseExample)
      .mockRejectedValueOnce({ response: { status: 429, headers: { 'retry-after': '8' } } })
      .mockResolvedValueOnce({ columns: ['id', '品类', '金额'], rows: [['A04', '蛋糕', '63']], truncated: false })
      .mockResolvedValueOnce({ columns: ['id', '品类', '金额'], rows: [['A04', '蛋糕', '64.00']], truncated: false })
    const source = 'SELECT 1 WHERE is_deleted = false'
    render(<ReactMarkdown components={{ pre: CourseCodeBlock }}>{'~~~course-sql sql-1\n' + source + '\n~~~'}</ReactMarkdown>)
    click('修改 SQL')
    fireEvent.change(screen.getByLabelText('修改 SQL 示例'), { target: { value: 'SELECT 2' } })
    click('变式练习')
    expect(screen.getByText(sqlExercises['sql-1'].task)).toBeInTheDocument()
    expect(screen.getByLabelText('练习 SQL')).toHaveValue(source)
    fireEvent.change(screen.getByLabelText('练习 SQL'), { target: { value: 'SELECT 3' } })
    click('运行并核对')
    expect(await screen.findByRole('alert')).toHaveTextContent('8 秒后再试')
    expect(screen.getByLabelText('练习 SQL')).toHaveValue('SELECT 3')
    click('运行并核对')
    expect(await screen.findByRole('status')).toHaveTextContent('第 1 行第 3 列得到 63')
    click('返回示例')
    expect(screen.getByLabelText('修改 SQL 示例')).toHaveValue('SELECT 2')
    click('变式练习')
    expect(screen.getByLabelText('练习 SQL')).toHaveValue('SELECT 3')
    click('运行并核对')
    expect(await screen.findByRole('status')).toHaveTextContent('全部对上了')
    click('重置练习')
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByLabelText('练习 SQL')).toHaveValue(source)
  })

  it('只给可执行样例添加运行按钮，修改后清除旧结果，失败保留 SQL', async () => {
    vi.mocked(previewCourseExample).mockResolvedValueOnce({ columns: ['price'], rows: [['72']], truncated: false })
      .mockRejectedValueOnce({ response: { status: 400, data: { message: '查询引用的列不存在' } } })
    render(<>
      <CourseCodeBlock><code className="language-sql">SELECT hidden</code></CourseCodeBlock>
      <CourseCodeBlock><code className="language-course-sql">SELECT 72 AS price</code></CourseCodeBlock>
    </>)
    click('运行示例')
    expect(await screen.findByText('72')).toBeInTheDocument()
    click('修改 SQL')
    const area = screen.getByRole('textbox', { name: '修改 SQL 示例' })
    fireEvent.change(area, { target: { value: 'SELECT x' } })
    expect(screen.queryByText('72')).toBeNull()
    click('运行示例')
    expect(await screen.findByRole('alert')).toHaveTextContent('查询引用的列不存在')
    expect(area).toHaveValue('SELECT x')
    click('恢复示例')
    expect(area).toHaveValue('SELECT 72 AS price')
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
