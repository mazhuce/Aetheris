export interface CourseCase {
  title: string
  brief: string
  columns: string[]
  rows: string[][]
  fields: {
    label: string
    answer: number | string
    unit?: string
    hint: string
    explanation: string
  }[]
  decision: {
    question: string
    choices: [label: string, consequence: string][]
    answer: 0 | 1 | 2
  }
}

// 单位由界面给出。数字可以等值输入，订单号、日期等文本保留前导零。
export function matchesField(input: string, expected: number | string) {
  const value = input.normalize('NFKC').trim()
  if (typeof expected === 'string') return value === expected.normalize('NFKC').trim()
  return /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(value) && Number(value) === expected
}
