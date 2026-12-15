import type { LearningPathSummary, ProjectView } from '@/api/learning'
import { courseLessons } from './courseMap'

interface RoleGuide {
  name: string
  goal: string
  chapters: string[]
  projects: string[]
  electives: [string, string][]
}

export const roleGuides: Record<string, RoleGuide> = {
  'de-basic': {
    name: '数据开发',
    goal: '从订单表取数，处理重复和异常，再做一份能和明细对得上的成交日报。',
    chapters: courseLessons
      .filter((lesson) => lesson.unit !== 'application' || ['metrics', 'quality', 'governance', 'privacy'].includes(lesson.id))
      .map((lesson) => lesson.id),
    projects: ['proj-gmv', 'proj-quality-production'],
    electives: [
      ['dg-l2-02', '改订单表前，查哪些表会受影响'],
      ['dg-l1-04', '金额对不上，逐单查支付和退款'],
      ['ops-l2-03', '日报没出齐，查哪天的数据迟到了'],
      ['ops-l3-05', '看板和日报不一致，按五分钟对账']
    ]
  },
  'dg-basic': {
    name: '数据治理',
    goal: '从一笔对不上的交易查起，找到问题数据、负责人和受影响的报表。',
    chapters: ['quality', 'governance', 'privacy'],
    projects: ['proj-quality', 'proj-lineage'],
    electives: [
      ['de-l2-04', '确认原表里有多少重复记录'],
      ['ops-l3-04', '查谁访问过用户表']
    ]
  },
  'ops-basic': {
    name: '数据运维',
    goal: '从没按时出的日报倒查上游，练习补数据，再检查任务恢复后有没有多算或漏算。',
    chapters: ['operations', 'incremental', 'realtime', 'privacy'],
    projects: ['proj-asset-operations', 'proj-quality-production'],
    electives: [
      ['de-l2-09', '同一时间收到两次更新，该留哪条'],
      ['dg-l2-02', '补数据前，查哪些下游表需要重跑']
    ]
  },
  'da-basic': {
    name: '数据分析',
    goal: '从成交额变化入手，拆开看下单、支付和退款，再把结论讲给运营听。',
    chapters: ['metrics', 'analysis', 'grain', 'windows'],
    projects: ['proj-analysis-report', 'proj-order-analytics'],
    electives: [
      ['de-l2-07', '对比支付和履约两种成交额'],
      ['dg-l1-01', '判断支付记录本身有没有异常']
    ]
  },
  'metrics-basic': {
    name: '数据产品与指标运营',
    goal: '弄清周报里的数字由谁维护、怎么算，改动前找出受影响的表。',
    chapters: ['metrics-design', 'governance', 'analysis', 'portfolio'],
    projects: ['proj-metric-report', 'proj-lineage'],
    electives: [
      ['da-l1-04', '分母换了，支付成功率会差多少'],
      ['dg-l2-03', '核对两张报表的买家数为什么不同']
    ]
  }
}

export const stageTitles: Record<string, string> = {
  'de-m1': '从订单表里取对数据',
  'de-m2': '处理重复订单和异常记录',
  'de-m3': '汇总门店销售，比较每天的成交额',
  'dg-m1': '找出交易里对不上的钱',
  'dg-m2': '查表的负责人和下游影响',
  'dg-m3': '排查问题表，隐藏敏感信息',
  'ops-m1': '查上游、补数据、设超时',
  'ops-m2': '核对上线检查和恢复后的数据',
  'ops-m3': '排查慢任务和数据访问记录',
  'da-m1': '算清支付成功率和客单价',
  'da-m2': '分析成交变化、下单和退款',
  'da-m3': '比较只买一次和多次购买的顾客',
  'metrics-m1': '找出需要复核的指标和负责人',
  'metrics-m2': '查哪些表在用，哪些表有风险',
  'metrics-m3': '准备经营周报，解释每个数字'
}

export function suggestedPath(paths: LearningPathSummary[], stored: string) {
  const unfinished = paths.filter((path) => path.completedLabs < path.labCount)
  return paths.find((path) => path.code === stored)
    ?? unfinished.find((path) => path.completedLabs > 0)
    ?? unfinished[0] ?? paths[0]
}

export function relatedProjects(path: string, projects: ProjectView[]) {
  const codes = roleGuides[path]?.projects ?? []
  return codes.flatMap((code) => projects.filter((item) => item.code === code))
}

export function lessonForLab(code: string) {
  const lessons = courseLessons.filter((lesson) => lesson.practice.some((exercise) => exercise.code === code))
  const path = lessons[0]?.practice.find((exercise) => exercise.code === code)?.path
  const order = path && roleGuides[path]?.chapters
  const first = order && order.find((id) => lessons.some((lesson) => lesson.id === id))
  return lessons.find((lesson) => lesson.id === first) ?? lessons[0]
}

export function difficultyLabel(value: string) {
  const labels: Record<string, string> = { easy: '基础', normal: '常规', medium: '进阶', hard: '挑战' }
  return labels[value] ?? value
}
