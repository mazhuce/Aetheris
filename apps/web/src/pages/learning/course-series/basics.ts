import type { CourseLesson } from '../courseMap'

export const tableLessons: CourseLesson[] = [
  {
    id: 'sql-types',
    unit: 'foundations',
    title: '从字段说明读懂一张表',
    objective: '区分编号、金额、时间和状态，知道一列该怎么存、怎么算、怎么验。',
    concepts: ['类型', '字段', '主键', 'VARCHAR', 'DECIMAL', 'CAST', 'NULL', '金额', '精度'],
    prerequisites: ['sql'],
    practice: [{ path: 'de-basic', code: 'de-l1-03', title: '数注册用户和游客的订单行' }],
    check: {
      question: '文本商品代码为 2、10，约定按字符逐位升序。谁在前？',
      choices: ['2', '10', '取决于金额'],
      answer: 1,
      explanation: '首位字符 1 排在 2 前。业务若想按数字大小排，应先确认所有代码可安全转数值。'
    },
    checks: [
      {
        question: '需要区分未付款、已付零元和已正常付款。只有实付金额能判清吗？',
        choices: ['可以，零元一律未付', '可以，空值一律未付', '还要支付状态和字段约定'],
        answer: 2,
        explanation: '零元可能使用了全额优惠。空值可能是未同步，单靠金额无法推定支付状态。'
      },
      {
        question: '原始表按订单追加每次修改，订单号全局唯一，每次修改的版本号从 1 递增。哪组列能区分不同版本？',
        choices: ['订单号加版本号', '订单号加买家号', '版本号加下单日'],
        answer: 0,
        explanation: '订单号确定对象，版本号确定修改次数。买家号可能一直不变，不同订单可以有相同版本号。'
      }
    ],
    interview: [
      { question: '拿到陌生表时先问哪三个问题？', answer: '一行是什么，哪些列能唯一定位它，金额和时间按什么单位和时区解释。然后抽样查空值、重复与边界。' },
      { question: '钱为什么经常存整数分？', answer: '单位固定到分时加减很直观，也避免浮点比较误差。涉及汇率、分摊或更小单位时，要约定更高精度和最终舍入环节。' },
      { question: '发现订单号重复就删一条吗？', answer: '先检查门店、日期、明细行和版本。有些重复是同一单的多件商品，有些才是重复投递。确认粒度后才能定保留规则。' }
    ]
  },
  {
    id: 'sql-filter',
    unit: 'foundations',
    title: '先选对行，再处理空值和时间',
    objective: '用括号、空值判断与时间边界把客服的要求写成不会多查或漏查的条件。',
    concepts: ['WHERE', 'NULL', 'AND', 'OR', 'LIKE', 'CASE', '时间范围', '去重', '排序'],
    prerequisites: ['sql-types'],
    practice: [
      { path: 'de-basic', code: 'de-l1-02', title: '查金额超过 500 的已支付记录' },
      { path: 'de-basic', code: 'de-l2-02', title: '查订单状态并标出异常' }
    ],
    check: {
      question: '要同时选出“状态等于待核”和“状态没填”的行，应该用哪条条件？',
      choices: ['status IN (\'待核\', NULL)', 'status = \'待核\' AND status IS NULL', 'status = \'待核\' OR status IS NULL'],
      answer: 2,
      explanation: '未填写必须单独用 IS NULL 判断，两类记录取并集。'
    },
    checks: [
      {
        question: '北京时间 UTC+8 的 8 月 1 日零点，换成 UTC 是什么时刻？',
        choices: ['7 月 31 日 16 点', '8 月 1 日 8 点', '8 月 1 日零点'],
        answer: 0,
        explanation: '本例两个时区相差 8 小时，向前减 8 小时要跨过日期边界。'
      },
      {
        question: '同一时刻有五笔订单，只能抽三笔。每天重跑要选中同样三笔，怎样排？',
        choices: ['只按时间降序', '时间降序，再按唯一订单号升序', '先 LIMIT 3 再按时间排序'],
        answer: 1,
        explanation: '时间相同的行仍需稳定的比较依据，唯一订单号可解决并列。'
      }
    ],
    interview: [
      { question: '查一天的数据为什么不用 23:59:59 当结束时间？', answer: '小数秒的记录会漏掉，例如 23:59:59.500。按业务时区求出两个零点，包含左端、排除右端。' },
      { question: '如何解释一个筛选条件删掉了多少订单？', answer: '先明确数原始行还是不同订单，再依次加条件，每次记下剩余数量和几条被排除的样本。重叠条件的影响依赖加条件的顺序。' },
      { question: 'NULL、空字符串和零有什么差别？', answer: 'NULL 是未知或缺失。空字符串是长度为零的文本，零是一个数值。清洗前要知道来源的约定，否则可能把未知金额误算成零。' }
    ]
  },
  {
    id: 'sql-group',
    unit: 'foundations',
    title: '分组、条件汇总与比率',
    objective: '从支付尝试中算成功笔数和成功率，识别跨门店汇总和分母为零的陷阱。',
    concepts: ['GROUP', 'BY', 'SUM', 'COUNT', 'HAVING', 'CASE', 'AVG', 'NULLIF', '分母', '加权平均'],
    prerequisites: ['sql-filter'],
    practice: [
      { path: 'de-basic', code: 'de-l1-05', title: '按订单状态统计笔数和金额' },
      { path: 'de-basic', code: 'de-l1-07', title: '查订单记录超过一行的店铺' },
      { path: 'da-basic', code: 'da-l1-01', title: '按天算支付成功率' }
    ],
    check: {
      question: '有三行评分 4、NULL、2。AVG(score) 与 AVG(COALESCE(score,0)) 分别是多少？',
      choices: ['2 和 3', '3 和 2', '都是 3'],
      answer: 1,
      explanation: '前者忽略空值，6 除以 2。后者将缺失补成 0，三行都进入分母。'
    },
    checks: [
      {
        question: '两个渠道各有同一位付费用户 U，另有各自独有的一人。平台去重人数是多少？',
        choices: ['3 人', '4 人', '2 人'],
        answer: 0,
        explanation: '两个渠道各有 2 人，简单相加会把 U 算两次。'
      },
      {
        question: '想看“真实请求超过 30 次且成功率低于 80% 的门店”，测试请求有独立标记。哪种顺序合适？',
        choices: ['先筛失败请求，再计算每店成功率', '先看所有门店成功率，再去测试请求', '先排除测试请求，分店汇总后筛次数和成功率'],
        answer: 2,
        explanation: '测试请求影响真实分母，应先过滤。次数和成功率都是分组后才能确定的结果。'
      }
    ],
    interview: [
      { question: '为什么日活不能把各小时人数直接相加？', answer: '同一用户可能跨小时出现。要按天对用户标识去重，或合并可去重的中间结果再计数。' },
      { question: '已经有分店均价和销量，怎么算全公司平均售价？', answer: '确认各店分子分母定义相同。优先汇总原始金额与件数再相除。只剩均价时用销量加权，还要提示已舍入的均价可能引入误差。' },
      { question: '报表中成功率突然全是 100%，你先看哪里？', answer: '核对分子分母的原始笔数，找一笔失败样本沿查询检查。常见原因是 WHERE 先删了失败记录，或者关联时只剩成功订单。' }
    ]
  }
]

export const joinLessons: CourseLesson[] = [
  {
    id: 'sql-joins',
    unit: 'foundations',
    title: '把两张表连起来，还要找得出漏单',
    objective: '手推内连接、左连接、未匹配记录和重复匹配，写出能核对的对账表。',
    concepts: ['JOIN', 'INNER', 'LEFT', 'FULL', 'ON', '反连接', '一对多', '关联放大', '对账'],
    prerequisites: ['grain'],
    practice: [
      { path: 'de-basic', code: 'de-l1-04', title: '查订单状态的中文名称' },
      { path: 'da-basic', code: 'da-l2-02', title: '算注册用户的下单率' },
      { path: 'dg-basic', code: 'dg-l1-04', title: '逐单查支付和退款差异' }
    ],
    check: {
      question: '左边同一个客户号两行，右边三行，按该客户号做内连接，输出几行？',
      choices: ['2 行', '3 行', '6 行'],
      answer: 2,
      explanation: '每条左行能匹配右侧三条，所以有 2 × 3 组组合。'
    },
    checks: [
      {
        question: '维表有同一商品两个不同月份的有效价格，订单只有商品号与下单日。怎样关联历史价格？',
        choices: ['总取最新价', '同时匹配商品号和生效时间区间', '只要商品号相同就匹配'],
        answer: 1,
        explanation: '需要取下单当时的价格，还应检查有效区间是否重叠。'
      },
      {
        question: 'A 表有编号 1、2，B 表有编号 2、3，两表各自唯一且不为空。全外连接后，双方都存在的编号有几个？',
        choices: ['1 个', '2 个', '3 个'],
        answer: 0,
        explanation: '输出有三行，但只有编号 2 能同时在两边找到。'
      }
    ],
    interview: [
      { question: 'LEFT JOIN 后行数有没有可能比原表更多？', answer: '有。只要一条左表记录匹配多条右表记录，就会展开多行。先查右表连接键的唯一性，再决定按什么规则汇总。' },
      { question: '订单号在两套系统中不全局唯一怎么办？', answer: '加入来源系统或门店组成业务键，检查键的空值和重复。必要时用可信的映射表对照，不能靠金额相近直接配对。' },
      { question: '对账为什么要保留无法匹配的账单？', answer: '它可能来自迟到的订单、错误编号、跨日结算或重复入账。先把未匹配项单列，按时间和流水回查，避免在汇总中掩盖差异。' }
    ]
  },
  {
    id: 'sql-subqueries',
    unit: 'foundations',
    title: '子查询、CTE 与集合运算',
    objective: '用存在性判断找出未购买用户，再把多来源名单合并成可核查的结果。',
    concepts: ['EXISTS', 'NOT', 'IN', '子查询', 'CTE', 'WITH', 'UNION', 'ALL', 'INTERSECT', 'EXCEPT'],
    prerequisites: ['sql-joins'],
    practice: [{ path: 'da-basic', code: 'da-l2-02', title: '算注册用户的下单率' }],
    check: {
      question: '活动页有 12 行点击，商城页有 9 行点击。先 UNION ALL 再计数，保留全部行会有多少？',
      choices: ['21', '最多 12', '要先看重复人数'],
      answer: 0,
      explanation: '保留所有来源记录，行数直接相加。只有求去重人数才需要看重合。'
    },
    checks: [
      {
        question: '外层有用户号为空的游客，内层也有一条空用户号。等号关联的 NOT EXISTS 会怎样对待该游客？',
        choices: ['内层已有空值，剔除游客', '整个查询不能运行', '相等条件不成立，游客也会留下'],
        answer: 2,
        explanation: '若业务要排除游客，应在外层显式筛 uid IS NOT NULL。'
      },
      {
        question: '需要查每个城市内高于本市均价的订单。哪一步能防止比较错对象？',
        choices: ['把全站均价放入 WHERE', '按城市算均价并用城市键关联', '先对所有订单金额去重'],
        answer: 1,
        explanation: '同一城市的订单才应该使用同一个比较基准，金额相同的订单也要参与平均。'
      }
    ],
    interview: [
      { question: '什么时候优先用 EXISTS？', answer: '只关心另一张表是否有匹配项，不需要取右表列时。比如从客户名单找出有退款记录的人，避免一个人因多笔退款出现多次。' },
      { question: 'CTE 一定比嵌套子查询快吗？', answer: '无法只看写法判断。它让中间结果更容易命名与检查，优化器可能内联或物化。比较执行计划、实际行数和耗时再决定。' },
      { question: '两个业务系统合并名单时，除了 UNION 还要注意什么？', answer: '确认账号是否同一个标识体系、列的顺序和含义是否一致。如果 7 在两套系统代表不同的人，先做可信的身份映射，避免误合并。' }
    ]
  }
]
