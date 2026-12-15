import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { courseLessons } from './courseMap'
import { readings, practiceQuestions } from './courseQuestions'
import { caseGroups, courseCases } from './courseCases'
import { matchesField } from './courseCase'
import CourseCasePanel from './CourseCasePanel'

afterEach(cleanup)

describe('课内动手练习', () => {
  it('每一章都有可执行的 SQL 或独立模拟工单，题库和讲义各用同一套数据', () => {
    const ids = courseLessons.map((lesson) => lesson.id)
    const workOrders = caseGroups.flatMap((group) => Object.keys(group))
    const withSql = ids.filter((id) => /^~~~course-sql /m.test(readings['./course-content/' + id + '.md']))
    expect([...workOrders, ...withSql].sort()).toEqual([...ids].sort())
    expect(workOrders.length).toBeGreaterThanOrEqual(56)
    expect(withSql.length).toBeGreaterThanOrEqual(26)
    for (const id of ids) {
      const items = practiceQuestions.filter((q) => q.lesson.id === id)
      expect(items.filter((q) => q.kind === 'choice'), id).toHaveLength(8)
      expect(items.filter((q) => q.kind === 'oral').length, id).toBeGreaterThanOrEqual(3)
    }
  })

  it('逐单检查样本、填写提示、决策选项与后果，不把缺数当作零', () => {
    const titles = new Set<string>()
    const prompts = new Set(practiceQuestions.map((q) => q.question))
    for (const [id, task] of Object.entries(courseCases)) {
      expect(titles.has(task.title), id).toBe(false)
      titles.add(task.title)
      expect(task.brief.trim().length, id).toBeGreaterThan(15)
      expect(task.rows.length, id).toBeGreaterThanOrEqual(3)
      expect(new Set(task.columns).size, id).toBe(task.columns.length)
      for (const row of task.rows) expect(row, id).toHaveLength(task.columns.length)
      expect(task.fields.length, id).toBeGreaterThanOrEqual(2)
      for (const field of task.fields) {
        expect(field.label.trim(), id).not.toBe('')
        expect(field.hint.trim(), id).not.toBe('')
        expect(field.explanation.trim(), id).not.toBe('')
        expect(matchesField('  ' + field.answer + '  ', field.answer), id).toBe(true)
        expect(matchesField('', field.answer), id).toBe(false)
      }
      expect(prompts.has(task.decision.question), id).toBe(false)
      prompts.add(task.decision.question)
      expect(task.decision.choices, id).toHaveLength(3)
      expect(task.decision.choices[task.decision.answer], id).toBeDefined()
      expect(new Set(task.decision.choices.map(([name]) => name.trim())).size, id).toBe(3)
      for (const [label, result] of task.decision.choices) {
        expect(label.trim(), id).not.toBe('')
        expect(result.trim(), id).not.toBe('')
      }
    }
    expect(matchesField(' ０３ ', '03')).toBe(true)
    expect(matchesField('3', '03')).toBe(false)
    expect(matchesField('00.00', 0)).toBe(true)
    expect(matchesField('　', 0)).toBe(false)
    expect(matchesField('3天', 3)).toBe(false)
    expect(matchesField('0x0f', 15)).toBe(false)
  })

  it('先独立计算，有错能查原因并修改，影响分析答错后可重试，重置不沿用旧输入', () => {
    const task = courseCases['spark-start']
    render(<MemoryRouter><CourseCasePanel task={task} /></MemoryRouter>)
    const panel = within(screen.getByRole('region', { name: '模拟工单' }))
    const submit = panel.getByRole('button', { name: '核对记录' })
    const fields = panel.getAllByRole('textbox')
    expect(submit).toBeDisabled()
    expect(panel.queryByText(task.fields[1].explanation)).toBeNull()
    fireEvent.change(fields[0], { target: { value: '７' } })
    fireEvent.change(fields[1], { target: { value: '80' } })
    fireEvent.click(submit)
    expect(panel.getByText(/已核对正确 1 \/ 2/)).toBeInTheDocument()
    expect(panel.getByText('再看看。' + task.fields[1].hint)).toBeInTheDocument()
    expect(panel.queryByRole('radio')).toBeNull()
    fireEvent.change(fields[1], { target: { value: '120' } })
    fireEvent.click(submit)
    const actions = panel.getAllByRole('radio')
    fireEvent.click(actions[0])
    const confirm = panel.getByRole('button', { name: '确认处理方案' })
    fireEvent.click(confirm)
    expect(panel.getByText(task.decision.choices[0][1])).toBeInTheDocument()
    fireEvent.click(actions[1])
    fireEvent.click(confirm)
    expect(panel.getByText('工单练习完成。')).toBeInTheDocument()
    expect(panel.queryByText(task.decision.choices[0][1])).toBeNull()
    fireEvent.click(panel.getByRole('button', { name: '重新练习' }))
    expect(panel.getByRole('button', { name: '核对记录' })).toBeDisabled()
    expect(fields[0]).toHaveValue('')
    expect(fields[1]).toHaveValue('')
    expect(panel.queryByRole('radio')).toBeNull()
  })
})
