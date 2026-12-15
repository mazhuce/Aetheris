import type { ProjectDetail } from '@/api/learning'

interface ProjectBrief {
  title?: string
  request: string
  deliverable: string
  checks: string[]
  steps?: Record<string, string>
}

export const projectBriefs: Record<string, ProjectBrief> = {
  'proj-gmv': {
    request: '运营开会前发现，8 月 1 日的日报比订单明细多。差在哪几笔？会上该用哪个数？',
    deliverable: '交付 2026-08-01 的门店汇总和成交日报，解释旧日报减去清洗后合计的差额。收到更正后，说明重算影响。',
    steps: {
      'de-l2-03': '复现旧练习的明细。先筛出当天未删除的记录，再取每单最后一次更新，排除数量不为正的订单。想一想，最后一次更新是删除时，这样会留下哪一行？',
      'de-l2-05': '复现门店旧报表。直接用原始表，当天未删除且数量为正的行都算，不按订单号去重。把各店金额加起来。',
      'de-l2-06': '复现旧日报。沿用旧报表的筛选规则算每天的成交额和变动比例，找出 8 月 1 日这一行。'
    },
    checks: [
      '复现旧算法时，各店合计能对上旧日报吗？本项目没有限定只算已支付订单。',
      '按订单号对照原始行和保留行。每笔少算或多算多少？加起来应等于旧日报减去清洗后合计。',
      '新流程先取每单最新版本再检查删除标记。收到更正后，哪些门店和日期要重算？怎么确认改对了？'
    ]
  },
  'proj-quality': {
    request: '财务关账前要确认支付数据有没有异常，哪些订单需要找人核实？',
    deliverable: '一张问题单，写出支付量和用户资料的检查结果、收退款总额、异常订单及跟进人。',
    checks: [
      '算平时的支付量时，是否排除了正在检查的 8 月 8 日？两项用户资料检查都用了全体用户吗？',
      '逐单核对用的是另一组对账表。只算已入账的流水，分清找不到订单、实收不符和退款过多。'
    ]
  },
  'proj-lineage': {
    request: '开发准备改订单原始表的字段。先找谁确认，改完先查哪些表和数字？',
    deliverable: '一份变更检查单，列明负责人、更新时间、直接用到这张表的表和买家人数的两种算法。',
    checks: [
      '逐张写出读取方式。只列直接读取原始表的下游，间接影响留作待查。',
      '解释哪些人会被排除在有效买家之外。browse 只代表订单表里出现过的人，不能当成网站访客。'
    ]
  },
  'proj-analysis-report': {
    request: '运营想知道哪天成交额变了多少，注册用户有多少下过单，各天订单后来退了多少笔？',
    deliverable: '一份经营简报，列出成交额变化、注册用户下单率、按下单日算的退款率和待查原因。',
    checks: [
      '挑一天复算涨跌，比较的是上一个有数据的日期。注册用户下单率覆盖全部注册用户。',
      '同一订单分两次退款只算一笔，记在下单日。仅凭退款率变化，能断定成交额变化的原因吗？'
    ]
  },
  'proj-metric-report': {
    request: '经营报表发布前，哪些数字还得找人确认？订单表有变动会影响哪些表？',
    deliverable: '一份发布前核对表，列出待复核指标、负责人、下游表和 8 月 1 日到 9 日的经营汇总。',
    checks: [
      '指标停用或复核太久都要列出。沿不同路径到达同一张表时，能说清每条路径经过几层吗？',
      '汇总要覆盖九天。分别说明成交额按哪些行相加、支付订单按什么去重、退款比例用什么做分母。'
    ]
  },
  'proj-order-analytics': {
    title: '大促后，哪些顾客值得回访',
    request: '大促结束了，运营想知道哪些顾客值得回访，首次下单后有多少人第二天又来，订单在哪一步少了？',
    deliverable: '一份大促复盘，写清顾客分组、次日回购比例、支付到发货和完成的比例及回访建议。',
    checks: [
      '用一位顾客的购买日期、次数和金额复算分组。首次下单的第二天有多笔订单，人数怎么算？',
      '核对发货率和完成率的分母。订单停在发货环节，还需要什么信息才能判断是否流失？'
    ]
  },
  'proj-quality-production': {
    title: '日报上线前，检查重跑和数据质量',
    request: '日报准备每天自动跑。值班同事想知道重算会不会重复计数，数据出错时看什么？',
    deliverable: '一份试跑记录，附每日订单数和金额、四项数据质量检查、三日平均金额及复查办法。',
    checks: [
      '同一份数据查两遍，抽一天对照笔数和金额。四项异常比例的分母都用了原表总行数吗？',
      '挑三天手算平均值。按天去重和跨天按订单号去重，在订单跨天更新时有什么区别？'
    ]
  },
  'proj-asset-operations': {
    title: '值班交接，排查迟到和缺失的数据',
    request: '周一交班，哪些表和指标该找负责人复查？哪些天的数据来晚了或没到齐？',
    deliverable: '一份值班交接单，列出表和指标负责人、待补日期、缺失行数和延迟告警建议。',
    checks: [
      '对照每位负责人的在线表、质量分和活跃指标，标出至少 90 天没复核的活跃指标。',
      '按日期分开核对到达时间和行数。用九天的延迟记录解释告警线怎么定，补完还要查什么？'
    ]
  }
}

// 只在项目里使用的早期题目。保留题目编号、原始字段要求和判分规则。
export const projectExercises: Record<string, { title: string; check: string }> = {
  'l3-rfm-segments': { title: '按最近购买时间、次数和消费金额给顾客分组', check: '挑一位购买过多次的顾客，逐笔核对金额和次数。' },
  'l3-daily-retention': { title: '有多少人首次下单后第二天又买了', check: '同一人第二天下了两单，人数只算一次。' },
  'l3-funnel-rates': { title: '付过款的订单有多少已发货、已完成', check: '核对两个比例是否都以支付订单数为分母。' },
  'l4-incremental-snapshot': { title: '按天去重，汇总订单笔数和成交额', check: '抽一笔跨天更新的订单，看看按天和跨天去重分别会保留几行。' },
  'l4-quality-baseline': { title: '查缺少用户、重复订单、异常状态和异常数量的比例', check: '四种情况可能重叠，不能把比例相加当作异常订单占比。' },
  'l4-daily-gmv-rolling': { title: '算每日成交额和近三天的平均值', check: '前两天还凑不满三天，你的平均值除以几？' },
  'l5-asset-inventory': { title: '按负责人清点在线表和在用指标', check: '一人同时管多张表和多个指标，关联后会把同一张表算几次？' },
  'l5-metric-review': { title: '找出超过 90 天没复核的在用指标', check: '刚好 90 天和已经停用的指标不该进入待办清单。' },
  'l6-sla-monitor': { title: '检查每天的数据是否按时到齐', check: '按时到达和行数齐全是两个条件，分别查一遍。' },
  'l6-backfill-plan': { title: '列出要补哪天的数据、原因和缺少的行数', check: '有的日期只是迟到，别把已经收到的行全部算作缺失。' },
  'l6-alert-threshold': { title: '根据过去的延迟，建议等多久再告警', check: '按延迟时间排序，看看大多数天的等待时间和最慢一天差多少。' }
}

// 服务端的 orderNo 在各课程模块内分别编号。跨模块项目要按工作步骤排列。
const projectOrder: Record<string, string[]> = {
  'proj-gmv': ['de-l2-03', 'de-l2-05', 'de-l2-06'],
  'proj-metric-report': ['metrics-l1-01', 'metrics-l2-02', 'metrics-l2-04'],
  'proj-asset-operations': ['l5-asset-inventory', 'l5-metric-review', 'l6-sla-monitor', 'l6-backfill-plan', 'l6-alert-threshold']
}

export function projectLabs(project: ProjectDetail) {
  const order = projectOrder[project.code]
  if (!order) return project.labs
  const rank = new Map(order.map((code, index) => [code, index]))
  return [...project.labs].sort((a, b) => (rank.get(a.code) ?? order.length) - (rank.get(b.code) ?? order.length))
}

export function exerciseProgress(project: ProjectDetail) {
  const labCount = project.labs.length
  const passedLabs = project.labs.filter((lab) => lab.passed).length
  return { labCount, passedLabs, percent: labCount ? Math.round(passedLabs * 100 / labCount) : 0 }
}
