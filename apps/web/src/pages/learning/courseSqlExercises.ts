import type { CourseExampleResult } from '@/api/courseExamples'

export interface SqlExercise {
  task: string
  hint: string
  edits: [from: string, to: string][]
  expected: (number | string | null)[][]
}

// 参考写法沿用讲义里的样本，只记录改动处。数值按值核对，编号和日期按原文核对。
export const sqlExercises: Record<string, SqlExercise> = {
  'sql-1': {
    task: '财务想单独核对作废的小票。只列出这些小票的订单号、品类和票面金额。',
    hint: '布尔值 true 表示已作废，只改 WHERE，金额算法不变。',
    edits: [['WHERE is_deleted = false', 'WHERE is_deleted = true']],
    expected: [['A04', '蛋糕', 64]]
  },
  'sql-2': {
    task: '店长想看每个品类卖了几件、收了多少钱，但只保留合计超过 35 元的品类。',
    hint: '门槛针对整个品类。先合计再筛选，别把单张 24 元和 16 元的小票都删掉。',
    edits: [['GROUP BY category', `GROUP BY category
HAVING SUM(quantity * unit_price) > 35`]],
    expected: [['面包', 5, 40]]
  },
  'sql-types-1': {
    task: '找出没有填金额的小票。保持原有四列，门店号和小票号都要保留开头的 0。',
    hint: '空金额没有可比较的数值，用 IS NULL 检查 cents，别把空值改成 0。',
    edits: [['FROM sample', `FROM sample
WHERE cents IS NULL`]],
    expected: [['03', '0008', null, null]]
  },
  'sql-filter-1': {
    task: '客服只要今天能直接联系的订单。保留原有时间、渠道和金额条件，去掉电话为空或只有空格的记录。',
    hint: 'CASE 只生成标记。把同一个空白判断写进 WHERE，要求清理后的号码不为空。',
    edits: [['  AND paid >= 100', `  AND paid >= 100
  AND NULLIF(TRIM(phone), '') IS NOT NULL`]],
    expected: [['A', 100, '可联系']]
  },
  'sql-group-1': {
    task: '交班时只看发生过支付失败的班次，但仍显示这些班次的全部尝试次数、成功次数和实收。',
    hint: '用 HAVING 数出每个班次的失败记录。如果先在 WHERE 只留失败，实收也会被筛掉。',
    edits: [['GROUP BY shift', `GROUP BY shift
HAVING SUM(CASE WHEN state = '失败' THEN 1 ELSE 0 END) > 0`]],
    expected: [['晚', 3, 1, 80]]
  },
  'grain-1': {
    task: '对账员要找一笔订单分多次支付的情况。只看成功支付至少两次的订单，显示订单号、成功支付总额和成功笔数。',
    hint: '在只保留成功付款的子查询中按订单号数行。最后一列的单位是笔。',
    edits: [
      [`SELECT order_id, SUM(amount) AS paid_amount
  FROM payments
  WHERE order_id IS NOT NULL AND pay_status = 'SUCCESS'
  GROUP BY order_id
)
SELECT order_id, paid_amount`, `SELECT order_id, SUM(amount) AS paid_amount, COUNT(*) AS paid_count
  FROM payments
  WHERE order_id IS NOT NULL AND pay_status = 'SUCCESS'
  GROUP BY order_id
  HAVING COUNT(*) >= 2
)
SELECT order_id, paid_amount, paid_count`]
    ],
    expected: [['A', 100, 2]]
  },
  'sql-joins-1': {
    task: '门店只负责追查有订单却没有银行回单的情况。保留原来四列，只显示这类订单。',
    hint: '检查连接后的两侧订单号。左边有记录而右边没有匹配，才叫没有回单。',
    edits: [['ORDER BY order_no;', `WHERE o.id IS NOT NULL AND r.id IS NULL
ORDER BY order_no;`]],
    expected: [['C', 20, null, '未见回单']]
  },
  'sql-subqueries-1': {
    task: '市场部改要买过东西的会员名单。一个会员只出现一次，按会员号升序。',
    hint: '主查询仍从会员表出发，判断销售记录是否存在即可，不要把两笔销售连成两行。',
    edits: [['WHERE NOT EXISTS (', 'WHERE EXISTS (']],
    expected: [[2], [4]]
  },
  'sql-subqueries-2': {
    task: '运营要看金额低于全店平均值的订单。仍显示订单号和金额，按订单号升序。',
    hint: '平均值来自同一批订单。子查询不动，改变外层比较条件并补上排序。',
    edits: [
      ['WHERE amount > (SELECT AVG(amount) FROM orders);', `WHERE amount < (SELECT AVG(amount) FROM orders)
ORDER BY id;`]
    ],
    expected: [['A', 20], ['B', 40]]
  },
  'windows-1': {
    task: '8 月 2 日的金额补齐了，是 80 元。把这一行加回 sample，重算三天的金额、前一天金额和日变化百分比。',
    hint: '补进金额表而非日历。8 月 3 日应当与 80 比，第一行仍没有前一天。',
    edits: [
      [`(DATE '2026-08-03', 120::numeric)`, `(DATE '2026-08-02', 80::numeric),
           (DATE '2026-08-03', 120::numeric)`]
    ],
    expected: [['2026-08-01', 100, null, null], ['2026-08-02', 80, 100, -20], ['2026-08-03', 120, 80, 50]]
  },
  'windows-2': {
    task: '财务只看北店。按时间、流水号逐笔累计，输出门店、流水号和逐笔累计额三列。',
    hint: '删去按同一时刻一起累计的那一列，保留包含 event_no 的窗口，按门店筛选。',
    edits: [
      [`       SUM(amount) OVER (PARTITION BY shop ORDER BY paid_at) AS time_total,
       SUM(amount) OVER (
           PARTITION BY shop ORDER BY paid_at, event_no
           ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
       ) AS row_total
FROM payments`, `       SUM(amount) OVER (
           PARTITION BY shop ORDER BY paid_at, event_no
           ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
       ) AS row_total
FROM payments
WHERE shop = '北店'`]
    ],
    expected: [['北店', 1, 20], ['北店', 2, 50], ['北店', 3, 65]]
  },
  'sql-top-1': {
    task: '饮品区只有两个推荐位。不允许并列占多个位置，同金额优先商品号小的。保留六列，按位置号升序。',
    hint: '按金额和商品号排出唯一位置。名次相同的 B、C 只能入选一个，别用 prize 或 tier 过滤。',
    edits: [
      [`FROM ranked
ORDER BY cat, slot;`, `FROM ranked
WHERE cat = '饮品' AND slot <= 2
ORDER BY cat, slot;`]
    ],
    expected: [['饮品', 'A', 100, 1, 1, 1], ['饮品', 'B', 90, 2, 2, 2]]
  },
  'sql-streak-1': {
    task: '活动只给连续登录 3 天及以上的用户发奖励。保留原来的用户、起止日期和天数，一段连续登录输出一行。',
    hint: '同一天登录两次只能算一天。保留前面的去重，在按连续段分组后筛天数。',
    edits: [['FROM marked GROUP BY uid, tag', `FROM marked GROUP BY uid, tag
HAVING COUNT(*) >= 3`]],
    expected: [['A', '2026-08-04', '2026-08-06', 3]]
  },
  'sql-retention-1': {
    task: '新需求看注册后第 2 天是否回来。例如第 1 天注册，要在第 3 天活跃。数据只到第 3 天，没到观察日期的组不展示。',
    hint: '匹配回访日和判断观察期是否完整的两个位置要一起改，仍保留没回来的会员做分母。',
    edits: [[`AND v.d = s.d + 1
WHERE s.d + 1 <= 3`, `AND v.d = s.d + 2
WHERE s.d + 2 <= 3`]],
    expected: [[1, 2, 1, 50]]
  },
  'sql-session-1': {
    task: '产品经理把规则改为间隔达到 30 分钟就另算一次访问。保留现有输出，按用户和访问序号排序。',
    hint: '原先恰好 30 分钟仍算一次访问。观察 A 在第 5 分钟和第 35 分钟的两次点击是否分开了。',
    edits: [['gap > 30', 'gap >= 30']],
    expected: [['A', 1, 0, 5, 2], ['A', 2, 35, 35, 1], ['A', 3, 66, 68, 2], ['B', 1, 6, 6, 1]]
  },
  'sql-funnel-1': {
    task: '运营要找看过、又加购同一件商品，但此后没有支付的用户。保留五列，方便回查时间。',
    hint: '先完成三步匹配，再找有加购时间但没有后续支付时间的人。先支付后加购不算完成这个漏斗。',
    edits: [['FROM paid ORDER BY uid,sku;', `FROM paid
WHERE t2 IS NOT NULL AND t3 IS NULL
ORDER BY uid,sku;`]],
    expected: [['B', 'X', 1, 3, null]]
  },
  'sql-snapshot-1': {
    task: '夜里重新出一版日报。业务变更仍截止第 24 小时前，到达时间放宽到第 26 小时前。保留有效订单的编号、版本和金额。',
    hint: '只放宽到达时间。A 的改价属于昨天，C 到了新的一天才发生。删除标记仍在取到最新版本后判断。',
    edits: [['WHERE changed < 24 AND arrived < 24', 'WHERE changed < 24 AND arrived < 26']],
    expected: [['A', 2, 80]]
  },
  'sql-audit-1': {
    task: '财务先处理有订单、也有扣款，但扣款超过应收的记录。差额仍用应收减去实收，保留原来五列。',
    hint: '要同时要求两边都有记录且实收大于应收。只按负差额筛选，会混入没有订单的扣款。',
    edits: [[`WHERE reason <> '一致' ORDER BY oid;`, `WHERE reason = '金额不符' AND diff < 0
ORDER BY oid;`]],
    expected: [['B', '金额不符', 80, 90, -10]]
  },
  'sql-balance-1': {
    task: '客服只想看第 2 笔之后的余额，包含第 2 笔。保留前面交易对余额的影响，仅显示流水号和逐笔余额，按流水号升序。',
    hint: '先算全部流水的累计余额，再到外层筛选。若只留下后两笔再累计，最初的 20 元就丢了。',
    edits: [
      [`)
SELECT seq, at_sec, delta,
       100 + SUM(delta) OVER (PARTITION BY uid ORDER BY at_sec) AS by_time,
       100 + SUM(delta) OVER (
         PARTITION BY uid ORDER BY at_sec,seq
         ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
       ) AS balance
FROM ledger ORDER BY seq;`, `), balances AS (
  SELECT seq, 100 + SUM(delta) OVER (
    PARTITION BY uid ORDER BY at_sec,seq
    ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
  ) AS balance FROM ledger
)
SELECT seq, balance FROM balances
WHERE seq >= 2 ORDER BY seq;`]
    ],
    expected: [[2, 90], [3, 100]]
  },
  'sql-balance-2': {
    task: '改成看含当天的近 3 个自然日。只要有流水的日期和这个时间段的净变动两列，按日期升序。',
    hint: '近三个自然日含当天，往前只需两天。没有流水的日期不会在表里占一行，按时间范围取窗口。',
    edits: [
      [`  SUM(delta) OVER (ORDER BY dt ROWS BETWEEN 6 PRECEDING AND CURRENT ROW) AS last_rows,
  SUM(delta) OVER (ORDER BY dt RANGE BETWEEN INTERVAL '6 days' PRECEDING AND CURRENT ROW) AS last_week`, `  SUM(delta) OVER (ORDER BY dt RANGE BETWEEN INTERVAL '2 days' PRECEDING AND CURRENT ROW) AS last_three_days`]
    ],
    expected: [['2026-08-01', 80], ['2026-08-06', 20], ['2026-08-08', 15]]
  },
  'model-1': {
    task: '财务要按下单时所在的大区看成交额。保留历史有效期关联，输出大区与总金额两列，金额从高到低排。',
    hint: '先按每张订单的日期找当时有效的记录，再按地区合计金额。直接用店铺当前地区会把旧订单算进华东。',
    edits: [
      ['SELECT f.order_id, d.shop_key, d.region, f.amount', 'SELECT d.region, SUM(f.amount) AS total_amount'],
      ['ORDER BY f.order_id;', `GROUP BY d.region
ORDER BY total_amount DESC;`]
    ],
    expected: [['华东', 200], ['华北', 100]]
  },
  'incremental-1': {
    task: '运营只要当前仍未支付、状态为 created 的订单。保留原来三列。',
    hint: '先找每单的最后状态，再筛选 created。提前筛会把 501 的旧记录误报为待支付。',
    edits: [['WHERE rank_no = 1', `WHERE rank_no = 1 AND status = 'created'`]],
    expected: [[502, 15, 'created']]
  },
  'fact-design-1': {
    task: '看 6 月 3 日收工时能交的退款日报。6 月 4 日才到的记录暂不计入。仍然按实际退款日分组，金额用分。',
    hint: '用到账记录的到达日期控制能看到哪些记录，分组和排序仍用 paid_day。',
    edits: [
      [`FROM refunds
GROUP BY paid_day`, `FROM refunds
WHERE arrived_day <= DATE '2026-06-03'
GROUP BY paid_day`]
    ],
    expected: [['2026-06-02', 1, 4000], ['2026-06-03', 1, 1000]]
  },
  'scd-1': {
    task: '我要看 6 月 3 日起归在运动品类下的退款。输出当天及以后、发生时属于运动品类的退款，保留原来五列。',
    hint: '先完成按时间匹配历史版本的连接，再筛选日期和品类。只把筛选写在 LEFT JOIN 的 ON 中，其他退款仍会保留。',
    edits: [
      ['ORDER BY r.refund_id;', `WHERE r.paid_day >= DATE '2026-06-03' AND d.category = '运动'
ORDER BY r.refund_id;`]
    ],
    expected: [['R2', '2026-06-03', 802, '运动', 1000]]
  },
  'warehouse-load-1': {
    task: '还原接收序号 103 结束时的状态。只用接收序号不超过 103 的记录，保留每笔退款的最新版本和金额。',
    hint: '先限定当时已经到达的记录，再给版本排名。若先选今天的最新版本再过滤，R3 会整笔丢掉。',
    edits: [[`  FROM raw_refund
)`, `  FROM raw_refund
  WHERE received_seq <= 103
)`]],
    expected: [['R1', 1, 4000], ['R3', 1, 3200]]
  },
  'warehouse-tests-1': {
    task: '先给补数同事一张缺失清单。只列预期有但实际完全没到的退款，保留原来五列。',
    hint: '缺行和多行要分开处理。检查 FULL JOIN 之后哪一边的退款编号为空。',
    edits: [
      ['WHERE e.qty IS DISTINCT FROM a.qty OR e.cents IS DISTINCT FROM a.cents', 'WHERE e.refund_id IS NOT NULL AND a.refund_id IS NULL']
    ],
    expected: [['R3', 1, 0, 3000, 0]]
  },
  'warehouse-repair-1': {
    task: '只向运营展示金额真的发生变化的日期。保留原来的六列，最后两列仍要显示全部日期的旧总额和新总额。',
    hint: '先在内层把整批总额算完，外层再筛差额不为零的行。否则没变的那天也会从总额中消失。',
    edits: [
      [`)
SELECT paid_day,`, `), comparison AS (
SELECT paid_day,`],
      [`FROM daily
ORDER BY paid_day;`, `FROM daily
)
SELECT * FROM comparison
WHERE difference_cent <> 0
ORDER BY paid_day;`]
    ],
    expected: [['2026-06-02', 4000, 7000, 3000, 5000, 8000]]
  },
  'quality-1': {
    task: '把没退款的订单 902 也放进支付样本，实收 25 元。按订单号升序，输出订单号、实收、退款、净收款。未退款时退款按 0 元算。',
    hint: '按订单分别汇总，再用收款表左连退款表。缺失退款额要先补成 0。',
    edits: [
      ['VALUES (901, 30), (901, 70)', 'VALUES (901, 30), (901, 70), (902, 25)'],
      [`SELECT p.order_id, p.paid_amount, r.refund_amount
FROM paid_by_order p
JOIN refunded_by_order r USING (order_id);`, `SELECT p.order_id, p.paid_amount, COALESCE(r.refund_amount, 0) AS refund_amount,
       p.paid_amount - COALESCE(r.refund_amount, 0) AS net_paid
FROM paid_by_order p
LEFT JOIN refunded_by_order r USING (order_id)
ORDER BY p.order_id;`]
    ],
    expected: [[901, 100, 30, 70], [902, 25, 0, 25]]
  },
  'metrics-1': {
    task: '运营想知道支付失败的规模。三列依次改成尝试次数、失败次数、失败率百分数，百分数保留两位小数。',
    hint: '失败次数等于尝试减成功。先分别加总，再以全体尝试次数为分母。',
    edits: [
      [`SUM(succeeded) AS successes,
       ROUND(100.0 * SUM(succeeded) / NULLIF(SUM(attempted), 0), 2) AS success_pct`, `SUM(attempted - succeeded) AS failures,
       ROUND(100.0 * SUM(attempted - succeeded) / NULLIF(SUM(attempted), 0), 2) AS failure_pct`]
    ],
    expected: [[100, 25, 25]]
  },
  'analysis-1': {
    task: '运营怀疑只有某个渠道的转化率掉了。按渠道汇总两天，输出渠道、转化人数、访客数和转化百分数，按渠道升序。访客按各日人次相加。',
    hint: '把日期维度换成渠道，注意 SELECT、GROUP BY 和 ORDER BY 要一起换。百分比仍从人数算。',
    edits: [
      ['SELECT dt, SUM(converted)', 'SELECT channel, SUM(converted)'],
      [`GROUP BY dt
ORDER BY dt;`, `GROUP BY channel
ORDER BY channel;`]
    ],
    expected: [['A', 60, 100, 60], ['B', 20, 100, 20]]
  }
}

export function referenceSql(source: string, exercise: SqlExercise) {
  return exercise.edits.reduce((sql, [from, to]) => sql.replace(from, () => to), source)
}

function sameValue(expected: string | number | null, actual: string | null) {
  if (typeof expected !== 'number') return expected === actual
  return actual !== null && /^-?\d+(?:\.\d+)?$/.test(actual) && Number(actual) === expected
}

function display(value: string | number | null) {
  if (value === null) return 'NULL'
  if (value === '') return '空字符串'
  if (typeof value === 'string' && value.length > 40) return value.slice(0, 40) + '…'
  return typeof value === 'string' && value === 'NULL' ? '文本「NULL」' : String(value)
}

export function checkExercise({ expected }: SqlExercise, result: CourseExampleResult) {
  const cols = expected[0].length
  if (result.columns.length !== cols) {
    return { matches: false, message: `需要 ${cols} 列，实际有 ${result.columns.length} 列。检查最后一段 SELECT。` }
  }
  if (result.truncated || result.rows.length !== expected.length) {
    return { matches: false, message: `需要 ${expected.length} 行，实际${result.truncated ? '超过 50' : '有 ' + result.rows.length} 行。先找出多了或少了哪些记录。` }
  }
  for (const [i, wanted] of expected.entries()) {
    const row = result.rows[i]
    const j = wanted.findIndex((value, col) => !sameValue(value, row[col]))
    if (j !== -1) {
      return {
        matches: false,
        message: `第 ${i + 1} 行第 ${j + 1} 列得到 ${display(row[j])}，预期是 ${display(wanted[j])}。请核对计算过程和输出顺序。`
      }
    }
  }
  return { matches: true, message: `这份样本的 ${expected.length} 行、${cols} 列全部对上了。可以换一组数据再验证做法。` }
}
