import { describe, expect, it } from 'vitest'
import { readings } from './courseQuestions'
import { checkExercise, referenceSql, sqlExercises } from './courseSqlExercises'

describe('教材 SQL 动手练习', () => {
  it('每段可试跑代码都能展开独立的练习和参考 SQL，不对普通代码块作处理', () => {
    const used = new Set<string>()
    for (const [file, markdown] of Object.entries(readings)) {
      for (const match of markdown.replace(/\r/g, '').matchAll(/^~~~course-sql(?: +([a-z0-9-]+))?\n([\s\S]*?)^~~~/gm)) {
        const [, id, sql] = match
        expect(id, file).toBeTruthy()
        expect(used.has(id), id).toBe(false)
        used.add(id)
        const exercise = sqlExercises[id]
        expect(exercise, id).toBeDefined()
        expect(exercise.task.trim(), id).not.toBe('')
        expect(exercise.hint.trim(), id).not.toBe('')
        expect(exercise.expected.length, id).toBeGreaterThan(0)
        for (const row of exercise.expected) expect(row, id).toHaveLength(exercise.expected[0].length)
        let next = sql
        for (const [from, to] of exercise.edits) {
          expect(next.split(from), id).toHaveLength(2)
          next = next.replace(from, () => to)
        }
        expect(referenceSql(sql, exercise), id).toBe(next)
        expect(next.trim(), id).not.toBe(sql.trim())
        expect(next.length, id).toBeLessThanOrEqual(4000)
      }
    }
    expect(used.size).toBeGreaterThanOrEqual(30)
    expect([...used].sort()).toEqual(Object.keys(sqlExercises).sort())
  })

  it('列名可变，编号前导零、NULL、行数、顺序和小数值仍须核对', () => {
    const exercise = sqlExercises['sql-types-1']
    const sample = { columns: ['店', '票号', '分', '元'], rows: [['03', '0008', null, null]], truncated: false }
    expect(checkExercise(exercise, sample).matches).toBe(true)
    expect(checkExercise(exercise, { ...sample, truncated: true }).matches).toBe(false)
    expect(checkExercise(exercise, { ...sample, columns: ['店'] }).message).toContain('需要 4 列')
    expect(checkExercise(exercise, { ...sample, rows: [] }).message).toContain('实际有 0 行')
    expect(checkExercise(exercise, { ...sample, rows: [['03', '8', null, null]] }).matches).toBe(false)
    expect(checkExercise(exercise, { ...sample, rows: [['03', '0008', 'NULL', null]] }).message).toContain('文本')
    const sales = sqlExercises['sql-2']
    const three = { columns: ['品类', '数量', '总额'], truncated: false }
    expect(checkExercise(sales, { ...three, rows: [['面包', '5', '40.00']] }).matches).toBe(true)
    expect(checkExercise(sales, { ...three, rows: [['面包', '5', '40.01']] }).matches).toBe(false)
    expect(checkExercise(sales, { ...three, rows: [['面包', '40', '5']] }).matches).toBe(false)
  })
})
