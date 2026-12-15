import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { courseLessons } from './courseMap'
import { chapterChecks, filterPractice, practiceQuestions, practiceSet, readings, type QuestionHistory } from './courseQuestions'

describe('教材与题库的内容约定', () => {
  it('每一篇讲义都有唯一的章节，服务端也能保存对应的进度', () => {
    const ids = courseLessons.map(({ id }) => id)
    const sources = Object.keys(readings).map((key) => key.split('/').pop()!.replace(/\.md$/, ''))
    const controller = readFileSync(resolve(process.cwd(),
      '../../services/learning/src/main/java/com/aetheris/learning/web/CourseProgressController.java'), 'utf8')
    const allowed = controller.split('LESSON_IDS = Set.of(')[1].split(');')[0]
    const serverIds = Array.from(allowed.matchAll(/"([^"]+)"/g), (m) => m[1])
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.every((id) => /^[a-z0-9-]{1,32}$/.test(id) && id !== 'practice')).toBe(true)
    expect(sources.sort()).toEqual([...ids].sort())
    expect(serverIds.sort()).toEqual([...ids].sort())
    for (const lesson of courseLessons) {
      expect(chapterChecks(lesson), lesson.id).toHaveLength(3)
      expect(lesson.interview.length, lesson.id).toBeGreaterThanOrEqual(3)
      for (const check of chapterChecks(lesson)) expect(check.explanation.trim()).not.toBe('')
    }
  })

  it('没有同名题干、缺失解析、空选项或无效答案', () => {
    const seen = new Map<string, string>()
    expect(new Set(practiceQuestions.map((q) => q.id)).size).toEqual(practiceQuestions.length)
    for (const q of practiceQuestions) {
      const key = q.question.replace(/\s+/g, '')
      expect(key, q.id).not.toBe('')
      expect(seen.get(key), q.id + ' 与 ' + seen.get(key) + ' 题干重复').toBeUndefined()
      seen.set(key, q.id)
      if (q.kind === 'oral') {
        expect(q.answer.trim(), q.id).not.toBe('')
      } else {
        expect(new Set(q.choices.map((s) => s.trim())).size, q.id).toBe(3)
        expect(q.choices[q.answer]?.trim(), q.id).toBeTruthy()
        expect(q.feedback.length, q.id).toEqual(q.choices.length)
        expect(q.feedback.every((text) => Boolean(text.trim())), q.id).toBe(true)
      }
    }
  })

  it('抽题尊重专题、章节和错题范围，每轮不重复，不修改教材顺序', () => {
    const all = filterPractice(practiceQuestions, 'patterns', '', '')
    const order = all.map((item) => item.id)
    expect(all.length).toBeGreaterThan(10)
    expect(all.every((q) => q.lesson.unit === 'patterns')).toBe(true)
    const found = filterPractice(practiceQuestions, '', 'sql-top', 'row_number 并列')
    expect(found.length).toBeGreaterThan(0)
    expect(found.every((q) => q.lesson.id === 'sql-top')).toBe(true)
    const sample = practiceSet(all, 'all', {})
    expect(new Set(sample.map((q) => q.id)).size).toBe(10)
    const history: QuestionHistory = { [all[0].id]: 'pass', [all[1].id]: 'miss' }
    expect(practiceSet(all, 'miss', history)).toEqual([all[1]])
    expect(practiceSet(all.slice(0, 3), 'new', history)).toEqual([all[2]])
    expect(all.map((item) => item.id)).toEqual(order)
  })
})
