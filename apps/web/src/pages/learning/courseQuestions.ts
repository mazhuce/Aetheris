import { courseLessons, courseUnits, type CourseLesson, type CourseCheck } from './courseMap'
import { splitReading } from './courseDrills'

export const readings = import.meta.glob('./course-content/*.md', {
  eager: true, query: '?raw', import: 'default'
}) as Record<string, string>

export function chapterChecks(lesson: CourseLesson) {
  return [lesson.check, ...(lesson.checks ?? [])]
}

export type PracticeQuestion = {
  id: string
  lesson: CourseLesson
  anchor: string
  question: string
} & (
  | { kind: 'choice'; choices: string[]; answer: number; feedback: string[] }
  | { kind: 'oral'; answer: string }
)

export const drillKey = (id: string) => 'drill:' + id
export const checkKey = (id: string, index: number) => 'check:' + id + ':' + index
export const oralKey = (id: string, index: number) => 'oral:' + id + ':' + index

// 题库和正文共用同一套题和解析。章节自测在题库里仅供复习，不会修改章节通过状态。
export const practiceQuestions: PracticeQuestion[] = courseLessons.flatMap((lesson) => {
  const reading = splitReading(readings['./course-content/' + lesson.id + '.md'])
  const drills = reading.sections.map(({ id, drill }): PracticeQuestion => ({
    id: drillKey(id), kind: 'choice', lesson, anchor: id, question: drill.question,
    choices: drill.choices.map(([title]) => title), answer: drill.answer,
    feedback: drill.choices.map(([, feedback]) => feedback)
  }))
  const checks = chapterChecks(lesson).map((check: CourseCheck, i): PracticeQuestion => ({
    id: checkKey(lesson.id, i), kind: 'choice', lesson, anchor: 'chapter-check', ...check,
    feedback: check.choices.map(() => check.explanation)
  }))
  const oral = lesson.interview.map((item, i): PracticeQuestion => ({
    id: oralKey(lesson.id, i), kind: 'oral', lesson, anchor: 'chapter-interview', ...item
  }))
  return [...drills, ...checks, ...oral]
})

export type QuestionHistory = Record<string, 'miss' | 'pass' | undefined>
export type QuestionScope = 'all' | 'new' | 'miss'

export function filterPractice(items: PracticeQuestion[], unit: string, lessonId: string, keyword: string) {
  const terms = keyword.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return items.filter(({ lesson, question }) => {
    if (unit && lesson.unit !== unit || lessonId && lesson.id !== lessonId) return false
    if (!terms.length) return true
    const searchable = [courseUnits.find((item) => item.id === lesson.unit)?.title,
      lesson.title, ...lesson.concepts, question].join(' ').toLowerCase()
    return terms.every((term) => searchable.includes(term))
  })
}

export function practiceSet(items: PracticeQuestion[], scope: QuestionScope, history: QuestionHistory, limit = 10) {
  const candidates = items.filter(({ id }) => scope === 'all'
    || (scope === 'miss' ? history[id] === 'miss' : !history[id]))
  // 局部洗牌，仅对本轮抽中的题目换位，不改目录和教材的顺序。
  const size = Math.min(limit, candidates.length)
  for (let i = 0; i < size; i++) {
    const index = i + Math.floor(Math.random() * (candidates.length - i))
    const old = candidates[i]
    candidates[i] = candidates[index]
    candidates[index] = old
  }
  return candidates.slice(0, size)
}
