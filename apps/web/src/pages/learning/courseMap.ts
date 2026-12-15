import { tableLessons, joinLessons } from './course-series/basics'
import { patternsLessons } from './course-series/patterns'
import { databaseLessons } from './course-series/database'
import { codeLessons } from './course-series/code'
import { clusterLessons } from './course-series/cluster'
import { warehouseLessons } from './course-series/warehouse'
import { streamLessons } from './course-series/stream'
import { coreReview } from './course-series/coreReview'

export interface CourseExercise {
  path: string
  code: string
  title: string
}

export const courseUnits = [
  { id: 'foundations', title: 'SQL 与数据基础' },
  { id: 'patterns', title: 'SQL 业务题拆解' },
  { id: 'databases', title: 'MySQL 与数据库原理' },
  { id: 'code', title: 'Linux、Java 与开发基础' },
  { id: 'engineering', title: '数据建模与开发' },
  { id: 'warehouse', title: '数仓实战与工程交付' },
  { id: 'cluster', title: 'Hadoop 与 Hive 离线数仓' },
  { id: 'spark', title: 'Spark 批处理与调优' },
  { id: 'stream', title: 'Kafka 与 Flink 实时开发' },
  { id: 'application', title: '数据分析与治理' },
  { id: 'capstone', title: '项目实战与面试' }
] as const

export interface CourseCheck {
  question: string
  choices: string[]
  answer: number
  explanation: string
}

export interface CourseLesson {
  id: string
  unit: typeof courseUnits[number]['id']
  title: string
  objective: string
  concepts: string[]
  prerequisites?: string[]
  practice: CourseExercise[]
  project?: { code: string; title: string }
  check: CourseCheck
  checks?: CourseCheck[]
  interview: { question: string; answer: string }[]
}

export const coursePath = '/learning/course'

const curriculum: CourseLesson[] = [
  {
    id: 'sql',
    unit: 'foundations',
    title: 'SQL 入门：从订单表取数',
    objective: '读懂字段说明，按业务条件筛选记录，并解释 NULL、分组与计数。',
    concepts: ['SELECT', 'WHERE', 'NULL', 'GROUP BY', 'HAVING', 'COUNT'],
    practice: [
      { path: 'de-basic', code: 'de-l1-01', title: '查一天的订单金额' },
      { path: 'de-basic', code: 'de-l1-02', title: '查金额超过 500 的已支付记录' },
      { path: 'de-basic', code: 'de-l1-03', title: '数注册用户和游客的订单行' },
      { path: 'de-basic', code: 'de-l1-05', title: '按订单状态统计笔数和金额' },
      { path: 'de-basic', code: 'de-l1-07', title: '查订单记录超过一行的店铺' }
    ],
    check: {
      question: '订单表有三行，user_id 依次是 7、NULL、7。这三种写法各返回多少：COUNT(*)、COUNT(user_id)、COUNT(DISTINCT user_id)？',
      choices: ['3、2、1', '3、3、2', '2、2、1'],
      answer: 0,
      explanation: '一共 3 行，user_id 有 2 行有值，去重后只剩用户 7。'
    },
    interview: [
      { question: '先筛有效订单，再找订单数超过 100 的门店。WHERE 和 HAVING 各写哪个条件？', answer: '用 WHERE 保留有效订单。按门店分组后，用 HAVING COUNT(*) > 100 留下订单数超过 100 的门店。' },
      { question: '要查最新 10 笔订单，为什么要写 ORDER BY？', answer: '按下单时间从新到旧排，再取前 10 条。时间相同的订单可以再按订单号排序，每次查询就能选出同一组。' }
    ]
  },
  ...tableLessons,
  {
    id: 'grain',
    unit: 'foundations',
    title: '数据粒度与多表关联',
    objective: '把订单、支付和退款放在正确的粒度上关联，识别金额被重复累加的原因。',
    concepts: ['数据粒度', '业务键', 'JOIN', 'LEFT JOIN', '去重计数', '关联放大'],
    prerequisites: ['sql-group'],
    practice: [
      { path: 'de-basic', code: 'de-l1-04', title: '查订单状态的中文名称' },
      { path: 'de-basic', code: 'de-l1-06', title: '数订单行、订单号和买家' },
      { path: 'da-basic', code: 'da-l1-03', title: '按城市算客单价' },
      { path: 'da-basic', code: 'da-l2-02', title: '算注册用户的下单率' }
    ],
    check: {
      question: '一笔订单有 2 条支付记录、3 条退款记录。三张表直接按订单号 JOIN，这笔订单会查出几行？',
      choices: ['2 行', '3 行', '6 行'],
      answer: 2,
      explanation: '每条支付都匹配 3 条退款，一共 2 × 3 = 6 行。要按订单对账，可以先把两张明细表各自汇总成一单一行。'
    },
    interview: [
      { question: '两张表 JOIN 后金额变大了，怎么查有没有重复算？', answer: '先确认每张表一行代表什么。对比连接前后的订单数、行数和金额，再抽查同一订单匹配了几行。' },
      { question: '想保留没支付过的订单，支付状态条件该写在 ON 还是 WHERE？', answer: '把右表的成功状态条件写在 LEFT JOIN 的 ON 中。未匹配成功支付的订单还会保留，右表字段为 NULL。' }
    ]
  },
  ...joinLessons,
  {
    id: 'windows',
    unit: 'foundations',
    title: 'CTE、窗口函数与日期边界',
    objective: '先分解计算粒度，再用窗口函数解决排名、取最新版本、日环比与缺失日期。',
    concepts: ['CTE', 'UNION ALL', 'ROW_NUMBER', 'RANK', 'LAG', '窗口框架', '日期轴', '半开区间'],
    prerequisites: ['sql', 'grain'],
    practice: [
      { path: 'da-basic', code: 'da-l2-04', title: '算品类排名和销售额占比' },
      { path: 'da-basic', code: 'da-l2-01', title: '比较相邻有数据日期的 GMV' },
      { path: 'de-basic', code: 'de-l2-01', title: '每个订单只保留最新记录' }
    ],
    check: {
      question: '日报只有 1 日和 3 日两行，按日期升序。3 日这行的 LAG(amount) 会取到哪天的金额？',
      choices: ['2 日', '1 日', '返回 NULL'],
      answer: 1,
      explanation: 'LAG 取排序后的上一行，这里是 1 日。要和前一个自然日比较，先补日期，再按业务规则处理缺失值。'
    },
    interview: [
      { question: '三个人的分数是 100、100、90。RANK、DENSE_RANK 和 ROW_NUMBER 各会怎么排？', answer: 'RANK 给出 1、1、3。DENSE_RANK 给出 1、1、2。ROW_NUMBER 给出 1、2、3，可用用户 ID 决定同分时谁排前面。' },
      { question: '查 6 月 1 日的订单，时间过滤条件怎么写？', answer: '先确认业务时区，再筛大于等于 6 月 1 日零点且小于 6 月 2 日零点。相邻日期可以共用同一个边界。' }
    ]
  },
  ...patternsLessons,
  ...databaseLessons,
  ...codeLessons,
  {
    id: 'model',
    unit: 'engineering',
    title: '事实表、维度表与历史版本',
    objective: '为订单明细和店铺维度选择粒度，在属性变化后仍能按历史口径复算。',
    concepts: ['事实表', '维度表', '星型模型', '自然键', '代理键', '缓慢变化维', 'SCD2', '可加性'],
    prerequisites: ['grain', 'windows'],
    practice: [
      { path: 'de-basic', code: 'de-l2-05', title: '按店铺算一天的销售' },
      { path: 'de-basic', code: 'de-l2-06', title: '算每日 GMV 的变动比例' }
    ],
    check: {
      question: '店铺从 6 月 1 日起归到华东。报表按下单时的区域统计，5 月 31 日的订单算到哪里？',
      choices: ['华东', '迁移前的区域', '两个区域各算一次'],
      answer: 1,
      explanation: '用店铺 ID 和下单时间找当时生效的店铺记录。6 月 1 日起的订单才归到华东。'
    },
    interview: [
      { question: '设计订单事实表时，怎么决定一行存一笔订单还是一件商品？', answer: '看报表要回答什么问题。订单总量可以用一单一行。要按商品算销量，就用一条订单商品明细一行，并把订单级金额放到合适的位置。' },
      { question: '店铺名写错和店铺换区域，分别怎么更新维度表？', answer: '改笔误可以覆盖原值，用 SCD1。报表需要按下单时的区域统计时，用 SCD2 保留新旧区域和各自的生效时间。' }
    ]
  },
  {
    id: 'warehouse',
    unit: 'engineering',
    title: '数仓分层与订单清洗',
    objective: '从原始订单快照设计明细与汇总，识别重复记录并规范状态枚举。',
    concepts: ['ODS', 'DWD', 'DWS', 'ADS', 'ROW_NUMBER', '枚举归一', '重复数据'],
    prerequisites: ['model', 'windows'],
    practice: [
      { path: 'de-basic', code: 'de-l2-01', title: '每个订单只保留最新记录' },
      { path: 'de-basic', code: 'de-l2-02', title: '查订单状态并标出异常' },
      { path: 'de-basic', code: 'de-l2-03', title: '清洗指定日期的订单' },
      { path: 'de-basic', code: 'de-l2-05', title: '按店铺算一天的销售' }
    ],
    project: { code: 'proj-gmv', title: '从原始订单做到成交日报' },
    check: {
      question: '同一订单有两条记录，更新时间一样。上游版本号越大越新，应该怎么选最新记录？',
      choices: ['只按更新时间取第一条', '时间相同的记录取版本号较大的那条', '对整行去重后取第一条'],
      answer: 1,
      explanation: '先按更新时间排，同一时间再按上游版本号排。两项都相同时，需要业务方给出下一条规则或确认哪条有效。'
    },
    interview: [
      { question: '用订单日报举例，ODS、DWD、DWS、ADS 各放什么？', answer: 'ODS 保存原始订单。DWD 清洗订单明细。DWS 按日期和店铺汇总。ADS 提供日报直接使用的结果。' },
      { question: '同一天的补数跑了两次，怎么检查结果？', answer: '固定输入后比较两次产出的行数、业务键和金额，再确认其他日期的数据保持原样。' }
    ]
  },
  {
    id: 'incremental',
    unit: 'engineering',
    title: '增量加载、幂等与分区性能',
    objective: '选择可靠的增量边界，处理并列版本和迟到记录，并比较批次重放结果。',
    concepts: ['增量水位', '幂等', '自然键', '事务', '分区裁剪', 'EXPLAIN', 'Shuffle', '数据倾斜', '迟到数据'],
    prerequisites: ['warehouse', 'windows'],
    practice: [
      { path: 'de-basic', code: 'de-l2-03', title: '清洗指定日期的订单' },
      { path: 'de-basic', code: 'de-l2-09', title: '更新时间相同时选最新版本' },
      { path: 'de-basic', code: 'de-l2-08', title: '把未删除订单的负数量改成 0' },
      { path: 'ops-basic', code: 'ops-l2-04', title: '补写一天的门店成交额' }
    ],
    check: {
      question: '上一批读到 updated_at = 10:00 就满了。还有几条 10:00 的记录没读，下一批怎么接着读？',
      choices: ['只读 10:00 之后的记录', '从 10:00 重读，然后直接追加所有结果', '用时间和可靠序号记录读到哪一条'],
      answer: 2,
      explanation: '时间和序号一起用，可以接着读同一时间里剩下的记录。也可以重读 10:00，再按业务键合并到目标表。'
    },
    interview: [
      { question: '查询只要一天的数据，怎么确认数据库读了哪些分区？', answer: '先确认 SQL 按分区列过滤，再用 EXPLAIN 查看扫描到的分区和过滤条件。练习表只用来检查日期条件，分区裁剪要用实际分区表验证。' },
      { question: '数据已经写入，读取位置还没保存，任务就停了。重启后会怎样？', answer: '任务可能再读一遍已经写入的数据。按业务键合并，或按目标日期覆盖，可以让重跑得到同一个结果。' },
      { question: '分布式 JOIN 只有几个任务特别慢，先查什么？', answer: '对比各分区行数，看看空值或热门键是不是把大量数据集中到少数分区。确认后再评估提前汇总或小表广播。' }
    ]
  },
  {
    id: 'operations',
    unit: 'engineering',
    title: '调度、补数与发布',
    objective: '读懂任务依赖、失败日志与补数范围，完成一次带验证的沙箱写练习。',
    concepts: ['任务依赖', '调度', '重试', '告警', '补数', '运行日志', '发布验收'],
    prerequisites: ['incremental'],
    practice: [
      { path: 'ops-basic', code: 'ops-l2-01', title: '查没设超时或超时太长的任务' },
      { path: 'ops-basic', code: 'ops-l2-02', title: '查汇总表的直接上游' },
      { path: 'ops-basic', code: 'ops-l2-03', title: '查迟到和缺行的日期' },
      { path: 'ops-basic', code: 'ops-l2-04', title: '补写一天的门店成交额' },
      { path: 'ops-basic', code: 'ops-l2-05', title: '把 GMV 日报超时设为 60 分钟' },
      { path: 'ops-basic', code: 'ops-l3-01', title: '找出发布前要复核的指标' },
      { path: 'ops-basic', code: 'ops-l3-02', title: '查哪些上线检查没通过' },
      { path: 'ops-basic', code: 'ops-l3-03', title: '查任务耗时和扫描比例' }
    ],
    check: {
      question: '5 月 3 日的上游数据还没到，日报任务失败了。先做什么？',
      choices: ['确认上游到数时间和要补跑的日期', '重试一次日报任务', '把当天销售额补成 0'],
      answer: 0,
      explanation: '等 5 月 3 日的数据准备好，按上游到下游的顺序补跑，最后核对日报。'
    },
    interview: [
      { question: '任务失败了，怎么判断能不能直接重试？', answer: '短时网络异常可在允许次数内重试。缺数据、字段改名或 SQL 算错时，先修好具体问题，再补跑受影响的日期。' },
      { question: '原来跑 5 分钟的日报今天跑了 30 分钟，先看什么？', answer: '和正常的一天对比排队时间、输入行数和各步骤耗时，找出时间花在哪一步。修好后用相近的数据量再跑一次。' }
    ]
  },
  {
    id: 'realtime',
    unit: 'engineering',
    title: '实时数据与湖仓入门',
    objective: '解释事件时间和迟到政策，验证检查点恢复与幂等，再用同一批支付数据核对实时初版和离线结果。',
    concepts: ['Kafka', 'Flink', '滚动窗口', '滑动窗口', '事件时间', '处理时间', '到达时间', 'CDC', 'Watermark', '检查点', 'Checkpoint', '消费位置', '重放', '幂等', '湖仓快照'],
    prerequisites: ['incremental', 'operations'],
    practice: [
      { path: 'ops-basic', code: 'ops-l3-05', title: '按五分钟核对实时和离线支付' },
      { path: 'ops-basic', code: 'ops-l3-06', title: '判断从检查点恢复后的投递' },
      { path: 'de-basic', code: 'de-l2-03', title: '清洗指定日期的订单' },
      { path: 'de-basic', code: 'de-l2-07', title: '分别算支付和履约 GMV' }
    ],
    check: {
      question: '按支付发生时间分窗。10:00 到 10:05 这一窗的实时结果在 10:07:00 截止，离线会补齐所有记录。一笔支付发生在 10:04:59，10:07:01 才收到，会算到哪里？',
      choices: ['10:05 窗口的实时结果', '10:00 窗口的离线结果', '10:00 窗口的实时和离线结果'],
      answer: 1,
      explanation: '10:04:59 属于 10:00 窗口。这笔支付比实时截止晚一秒，由离线结果补上。'
    },
    interview: [
      { question: 'Flink 从检查点恢复后再读到一笔支付，怎么避免重复写入？', answer: '如果这笔支付已写入，下游可以按支付事件 ID 去重，或用与检查点配合的事务提交。还要确认消息源能从保存的位置重新读取。' },
      { question: '五分钟窗口的结束时间和 Watermark 有什么区别？', answer: '窗口结束时间和开始时间一起决定哪些事件归到这组。Watermark 表示系统处理到的事件时间进度，窗口可据此输出结果。实训还用实际到达时间设了一个固定截止点，方便对账。' },
      { question: '离线结果比实时多 40 元，怎么查是不是有支付迟到了？', answer: '对比同一窗口的两份支付 ID。检查仅在离线出现的记录何时到达，再看迟到记录的金额加起来是否正好是 40 元。' },
      { question: '今天要复算上周报表，怎么用湖仓快照？', answer: '找到上周使用的快照版本，用当时的指标算法和日期范围重跑。对比新旧快照也能看到后来补了哪些数据。' }
    ]
  },
  ...warehouseLessons,
  ...clusterLessons,
  ...streamLessons,
  {
    id: 'metrics',
    unit: 'application',
    title: '支付成功率与经营分析',
    objective: '定义流水和订单成功率，练习从异常指标回查数据口径。',
    concepts: ['指标口径', '流水成功率', '订单成功率', '分子分母', 'GMV', 'NULLIF'],
    prerequisites: ['grain', 'windows'],
    practice: [
      { path: 'da-basic', code: 'da-l1-01', title: '按天算支付成功率' },
      { path: 'da-basic', code: 'da-l1-04', title: '比较两种支付成功率' },
      { path: 'da-basic', code: 'da-l2-01', title: '比较相邻有数据日期的 GMV' },
      { path: 'de-basic', code: 'de-l2-07', title: '分别算支付和履约 GMV' }
    ],
    check: {
      question: '订单 A 付了 2 次，第 2 次成功。订单 B 付了 1 次，失败。按支付次数和按订单计算，成功率各是多少？',
      choices: ['50.00%、50.00%', '33.33%、50.00%', '33.33%、33.33%'],
      answer: 1,
      explanation: '按次数是 1 次成功 ÷ 3 次支付。按订单是 1 个付成功的订单 ÷ 2 个发起支付的订单。'
    },
    interview: [
      { question: '按订单算的成功率升了，按支付次数算的却降了。举个例子。', answer: '第一天两单各付一次，一单成功，两种算法都是 50%。第二天两单都是到第 3 次才成功，按订单是 100%，按次数是 2/6，约 33%。' },
      { question: '昨天的日报没产出，今天用 LAG 取到的是哪天？', answer: '按日期升序时，LAG 取上一个有记录的日期。要算昨天，先补齐日期，再按规则区分数据没到和实际成交额为零。' }
    ]
  },
  {
    id: 'analysis',
    unit: 'application',
    title: '经营分析、漏斗与用户分层',
    objective: '区分业务量、结构和组内变化，透过适当分母解释转化、退款与用户行为。',
    concepts: ['漏斗', '观察窗口', '用户分层', '退款率', '渠道结构', '归因', '真实样本'],
    prerequisites: ['metrics', 'windows'],
    practice: [
      { path: 'da-basic', code: 'da-l1-02', title: '按品类排销售额' },
      { path: 'da-basic', code: 'da-l2-02', title: '算注册用户的下单率' },
      { path: 'da-basic', code: 'da-l2-03', title: '按下单日算退款率' },
      { path: 'da-basic', code: 'da-l2-05', title: '比较不同访客的转化率' },
      { path: 'da-basic', code: 'da-l3-01', title: '算单次和复购买家的消费' },
      { path: 'metrics-basic', code: 'metrics-l2-05', title: '按品类算成交额和退款比例' }
    ],
    project: { code: 'proj-analysis-report', title: '电商经营分析报告' },
    check: {
      question: 'A 渠道转化率一直是 10%，B 渠道一直是 40%。哪种变化会拉低总转化率？',
      choices: ['A 渠道的访问占比变大', '两个渠道的访问量都翻倍', 'B 渠道的访问占比变大'],
      answer: 0,
      explanation: '总转化率是两个渠道的总转化人数除以总访问人数。转化率较低的 A 占了更多访问，总转化率就会下降。'
    },
    interview: [
      { question: '怎么算新用户注册后 7 天内的付费转化率？', answer: '分母是已观察满 7 天的注册用户。分子是这批人中注册后 7 天内至少成功付过一次的人。每个用户只算一次。' },
      { question: 'A 渠道转化率比 B 高 3 个百分点，调预算前要查什么？', answer: '先核对两边的算法、样本量和用户构成，再看获客成本和能增加多少流量。可以拿一小部分预算试投，比较实际效果。' }
    ]
  },
  {
    id: 'quality',
    unit: 'application',
    title: '数据质量、对账与血缘',
    objective: '设计质量规则，解释跨表差异，并追踪字段变更影响。',
    concepts: ['数据质量', '主键唯一', '业务重复', '跨表对账', '孤儿支付', '阈值告警'],
    prerequisites: ['grain', 'metrics'],
    practice: [
      { path: 'dg-basic', code: 'dg-l1-01', title: '查支付行数是否异常' },
      { path: 'dg-basic', code: 'dg-l1-02', title: '查手机号缺失比例和城市合规比例' },
      { path: 'dg-basic', code: 'dg-l1-03', title: '核对订单、支付和退款总金额' },
      { path: 'dg-basic', code: 'dg-l1-04', title: '逐单查支付和退款差异' },
      { path: 'de-basic', code: 'de-l2-04', title: '数一天里重复了多少订单行' },
      { path: 'dg-basic', code: 'dg-l2-02', title: '查直接使用订单原始表的下游表' }
    ],
    project: { code: 'proj-quality', title: '检查交易数据质量并对账' },
    check: {
      question: '同一笔支付可能上报两次，生成两个不同的流水号。优先用什么确认两条记录是否是同一笔支付？',
      choices: ['流水号', '支付日期和金额', '上游生成的支付事件 ID'],
      answer: 2,
      explanation: '同一个支付事件 ID 能把重复上报的记录对上。日期和金额相同的记录，也可能是两次正常支付。'
    },
    interview: [
      { question: '订单应付 100 元，成功支付合计 80 元。你会查什么？', answer: '先核对订单号、日期、币种和成功状态。再逐笔看有没有漏记、分次支付或尚未到的数据。需要扣退款时，单独核对退款记录。' },
      { question: '数据血缘和数据目录有什么区别？', answer: '目录帮助找到资产，查看负责人、字段和用法。血缘展示这张表从哪里来、哪些报表和任务会用它。' }
    ]
  },
  {
    id: 'governance',
    unit: 'application',
    title: '元数据、血缘与变更影响',
    objective: '从数据目录定位资产与负责人，沿下游追查变更影响并给出回归顺序。',
    concepts: ['元数据', '数据目录', '字段级血缘', '递归 CTE', '依赖图', '影响分析', '数据资产'],
    prerequisites: ['quality', 'grain'],
    practice: [
      { path: 'dg-basic', code: 'dg-l2-01', title: '查订单原始表的负责人和刷新日期' },
      { path: 'dg-basic', code: 'dg-l2-02', title: '查直接使用订单原始表的下游表' },
      { path: 'dg-basic', code: 'dg-l2-03', title: '比较两种买家计数' },
      { path: 'dg-basic', code: 'dg-l3-01', title: '查非在线或质量分低的表' },
      { path: 'metrics-basic', code: 'metrics-l2-01', title: '按数据层统计在线表' },
      { path: 'metrics-basic', code: 'metrics-l2-02', title: '沿血缘查出所有下游表' },
      { path: 'metrics-basic', code: 'metrics-l2-03', title: '列出非在线或质量分不到 95 的表' }
    ],
    project: { code: 'proj-lineage', title: '查订单原始表的下游影响' },
    check: {
      question: '一张表改了字段，通过两条依赖路径影响同一个看板。汇总受影响的资产时，这个看板算几次？',
      choices: ['算两次，每条路径一次', '算零次，因为看板没有直接读表', '算一次，并记录两条路径'],
      answer: 2,
      explanation: '受影响的看板只有一个。保留两条路径，方便检查哪两个地方需要修改和验证。'
    },
    interview: [
      { question: '准备删掉一列，怎么找出哪些任务会受影响？', answer: '先用表级血缘找到相关任务，再查字段血缘、SQL、视图和指标定义。还要问清是否有取数脚本或人工报表在用这列。' },
      { question: 'A 依赖 B，B 又依赖 A。用递归查依赖时怎么处理？', answer: '记录当前路径上已访问的节点，遇到旧节点就停止沿这条路径往下走，并把这组循环依赖记下来。' }
    ]
  },
  {
    id: 'privacy',
    unit: 'application',
    title: '数据标准、敏感字段与访问审计',
    objective: '查字段的含义和敏感级别，练习脱敏，并记录谁在什么期限内可以使用哪些数据。',
    concepts: ['字段标准', '敏感数据', '脱敏', '最小权限', '访问期限', '审计'],
    prerequisites: ['governance'],
    practice: [
      { path: 'dg-basic', code: 'dg-l3-02', title: '隐藏杭州样本用户的手机号中间四位' },
      { path: 'ops-basic', code: 'ops-l3-04', title: '查谁访问了用户表' }
    ],
    check: {
      question: '只需要看各渠道的订单量。下面哪项权限范围最小、也够用？',
      choices: ['读取订单明细及客户联系方式', '读取各渠道的订单量汇总', '读取每单的渠道、订单号和下单时间'],
      answer: 1,
      explanation: '已经按渠道汇总的订单量可以直接回答问题。授权时可以同时设定使用期限。'
    },
    interview: [
      { question: '手机号中间四位打了星号，还可能认出是谁吗？', answer: '可能。姓名、地址或其他字段合在一起仍可能指向同一个人。还要检查输出列和谁可以访问。' },
      { question: '授予分析师一周的读权限，要记下什么？', answer: '记录申请人、批准人、用途、可读的表和字段，以及到期时间。到期后回收并查看有没有异常访问。' }
    ]
  },
  {
    id: 'metrics-design',
    unit: 'capstone',
    title: '指标体系、版本管理与报表验收',
    objective: '把业务提问转成有版本的指标口径，用 SQL 和对照样例验收一份周报。',
    concepts: ['指标树', '指标字典', '口径版本', '可加性', '语义层', '报表验收'],
    prerequisites: ['analysis', 'governance', 'privacy'],
    practice: [
      { path: 'metrics-basic', code: 'metrics-l1-01', title: '查停用或需要复核的指标' },
      { path: 'metrics-basic', code: 'metrics-l1-02', title: '按负责人统计指标状态' },
      { path: 'metrics-basic', code: 'metrics-l2-02', title: '沿血缘查出所有下游表' },
      { path: 'metrics-basic', code: 'metrics-l2-04', title: '算周报的成交额、支付订单和退款比例' }
    ],
    project: { code: 'proj-metric-report', title: '查指标并做经营汇总' },
    check: {
      question: '门店 A 有效订单 2 笔，其中 1 笔退款。门店 B 有效订单 8 笔，退款 0 笔。两家合起来退款率是多少？',
      choices: ['25%', '10%', '50%'],
      answer: 1,
      explanation: '两店一共有 10 笔有效订单，其中 1 笔退款。合并退款率是 1 ÷ 10 = 10%。'
    },
    interview: [
      { question: '两个看板都显示 GMV，数值不同。怎么查？', answer: '对比统计日期、订单状态、金额单位和是否扣退款。选同一组订单，用两个算法各算一遍，找出差异从哪条规则来。' },
      { question: '怎么让同事能复查你做的周报？', answer: '给出数据日期、指标版本、用来试算的订单和预期结果。准备跨日退款、当天没有订单、数据还没到的例子。' }
    ]
  },
  {
    id: 'portfolio',
    unit: 'capstone',
    title: '综合项目与面试表达',
    objective: '交付可复核的交易周报和项目说明，让面试回答对应自己做过的工作。',
    concepts: ['项目文档', '运行证据', '技术面试', '复盘', '求职作品'],
    prerequisites: ['metrics-design', 'quality'],
    practice: [
      { path: 'metrics-basic', code: 'metrics-l1-01', title: '查停用或需要复核的指标' },
      { path: 'metrics-basic', code: 'metrics-l2-02', title: '沿血缘查出所有下游表' },
      { path: 'metrics-basic', code: 'metrics-l2-04', title: '算周报的成交额、支付订单和退款比例' }
    ],
    project: { code: 'proj-metric-report', title: '查指标并做经营汇总' },
    check: {
      question: '你用练习数据做了支付对账。作品集上哪段介绍最方便面试官核对？',
      choices: ['列出做过的功能和用过的工具', '只列出几天的对账金额', '说明用的样本、查到的差异和复核方法'],
      answer: 2,
      explanation: '说清样本范围，再展示一个实际查到的差额和如何复算。面试官可以根据这些细节追问。'
    },
    interview: [
      { question: '用 90 秒介绍你做的交易数据项目。', answer: '说清要解决的问题、用的数据、你负责哪一步和怎么验证。可以选一条关键 SQL，举例说明你查到了哪笔订单的差异。' },
      { question: '周报要新增按渠道统计，你会先问业务方什么？', answer: '先问按订单、支付还是用户认渠道。再确认一个用户用了两个渠道时怎么算、缺渠道的记录放哪里。选几条订单验算，并核对总计。' }
    ]
  }
]

export const courseLessons: CourseLesson[] = curriculum.map((lesson) => {
  const extra = coreReview[lesson.id]
  return extra ? { ...lesson, checks: extra.checks, interview: [...lesson.interview, extra.interview] } : lesson
})
