## 先聚合到需要比较的粒度

如果直接在订单明细上使用 LAG，上一行是上一条订单明细。计算每天的 GMV 环比，需要先得到一日一行，再对日期排序开窗。CTE 可以给每一步命名，便于单独检查结果。不同来源需要上下拼接时，用 UNION ALL 保留原始记录，用 UNION 去除完全相同的行，并确认去重正是所需口径。

## 排名、取第一条和上一期

RANK 允许并列且跳号，例如 1、1、3。DENSE_RANK 并列后继续下一名。ROW_NUMBER 为每行分配唯一序号，适合在定义好次级排序规则后取每组首行。若用 SUM 计算逐条累计值，显式写 ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW，并给出确定的行序。分组汇总和开窗的区别在于，前者改变结果的粒度，后者保留输入行。

## 例题：日期不连续怎么办

1 日金额 100，2 日没有数据，3 日金额 120。本例把缺数保留为 NULL。若直接在两条记录上用 LAG，3 日会得到 1 日金额。先补自然日轴，2 日和 3 日的日环比都应为 NULL。

~~~sql
WITH sample(dt, amount) AS (
    VALUES (DATE '2026-08-01', 100::numeric),
           (DATE '2026-08-03', 120::numeric)
), calendar AS (
    SELECT DATE '2026-08-01' + n AS dt
    FROM generate_series(0, 2) AS series(n)
), daily AS (
    SELECT c.dt, s.amount,
           LAG(s.amount) OVER (ORDER BY c.dt) AS previous_amount
    FROM calendar c
    LEFT JOIN sample s ON s.dt = c.dt
)
SELECT dt, amount, previous_amount,
       ROUND(100 * (amount - previous_amount) / NULLIF(previous_amount, 0), 2) AS change_pct
FROM daily
ORDER BY dt;
~~~

先核对每个日期都有一行。只有确认渠道或商店当天确实无交易时，才可按业务要求补零。按时间戳过滤某一天时，先确定业务时区，再使用「开始时间 ≤ 事件时间 < 结束时间」，使相邻日期不重复计入边界事件。
