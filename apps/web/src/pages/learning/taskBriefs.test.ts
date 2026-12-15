import { describe, expect, it } from 'vitest'
import { courseLessons } from './courseMap'
import { taskBriefs } from './taskBriefs'

const exercises = courseLessons.flatMap(lesson => lesson.practice)
const codes = [...new Set(exercises.map(exercise => exercise.code))].sort()

describe('task briefs', () => {
  it('covers exactly the 53 exercises across the five course paths', () => {
    expect(new Set(exercises.map(exercise => exercise.path)).size).toBe(5)
    expect(codes).toHaveLength(53)
    expect(Object.keys(taskBriefs).sort()).toEqual(codes)
  })

  it.each(codes)('gives %s a short request and a separate check', code => {
    const { request, check } = taskBriefs[code]
    expect(request).toMatch(/^[^。！？]+。$/)
    expect(check.trim()).not.toBe('')
    expect(check).not.toBe(request)
    expect(request + check).not.toMatch(/[：:；;\r\n]/)
  })

  it('keeps the date when the detailed instructions only refer to that day', () => {
    for (const code of ['de-l1-04', 'de-l2-02', 'de-l2-05', 'metrics-l2-04', 'ops-l3-03', 'ops-l3-04']) {
      expect(taskBriefs[code].request).toContain('2026 年')
    }
  })

  it('distinguishes the cleaned comparison data from both original reports', () => {
    expect(taskBriefs['de-l2-03'].request).toMatch(/清洗.*对照/)
    for (const code of ['de-l2-05', 'de-l2-06']) {
      expect(taskBriefs[code].request).toContain('旧报表')
      expect(taskBriefs[code].check).toContain('没按订单号去重')
    }
  })
})
