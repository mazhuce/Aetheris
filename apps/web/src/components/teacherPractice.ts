import type { PersonalNote } from '@/api/personalNotes'

export interface LessonPractice {
  area: string
  labCode: string
  title: string
  question: string
  recorded?: boolean
}

export type TeacherPractice = LessonPractice | { note: PersonalNote; question: string }

export const LESSON_PRACTICES: [LessonPractice, ...LessonPractice[]] = [
  {
    area: '数据分析',
    labCode: 'metrics-l2-04',
    title: '经营周报总览',
    question: '如果一份报表的结果和预期不同，你会先检查什么？',
    recorded: true
  },
  {
    area: '数据开发',
    labCode: 'de-l2-01',
    title: '幂等去重',
    question: '如果同一笔订单被重复同步，怎样只保留最新一条？第二次运行时，你会怎么确认结果一致？'
  },
  {
    area: '数据建模',
    labCode: 'de-l2-05',
    title: '店铺日销售聚合',
    question: '订单明细表和店铺日报中，一行分别代表什么？如果要统计一个月的去重买家数，能直接把每日买家数相加吗？'
  },
  {
    area: '数据治理',
    labCode: 'dg-l1-01',
    title: '表级质量核查',
    question: '一张订单表今天的行数下降了三成。你会怎么判断是正常业务波动，还是上游数据出了问题？'
  }
]

export function practiceFromNote(note: PersonalNote): TeacherPractice {
  const question = note.kind === 'memory'
    ? `请讲讲「${note.title}」这段经历。你负责哪一步，为什么这样做，最后怎么验证结果？`
    : `请用自己的话解释「${note.title}」。举一个用得到它的例子，说说你会怎样验证做法。`
  return { note, question }
}
