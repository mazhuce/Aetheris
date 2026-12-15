## 先聚合到需要比较的粒度

如果直接在订单明细上使用 LAG，上一行是上一条订单明细。计算每天的 GMV 环比，需要先得到一日一行，再对日期排序开窗。CTE 可以给每一步命名，便于单独检查结果。不同来源需要上下拼接时，用 UNION ALL 保留原始记录，用 UNION 去除完全相同的行，并确认去重正是所需口径。

<!-- drill: window-day -->

## 排名、取第一条和上一期

RANK 允许并列且跳号，例如 1、1、3。DENSE_RANK 并列后继续下一名。ROW_NUMBER 为每行分配唯一序号，适合在定义好次级排序规则后取每组首行。若用 SUM 计算逐条累计值，显式写 ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW，并给出确定的行序。分组汇总和开窗的区别在于，前者改变结果的粒度，后者保留输入行。

<!-- drill: window-revision -->

## 例题：日期不连续怎么办

1 日金额 100，2 日没有数据，3 日金额 120。本例把缺数保留为 NULL。若直接在两条记录上用 LAG，3 日会得到 1 日金额。先补自然日轴，2 日和 3 日的日环比都应为 NULL。

~~~course-sql windows-1
WITH sample(dt, amount) AS (
    VALUES (DATE '2026-08-01', 100::numeric),
           (DATE '2026-08-03', 120::numeric)
), calendar(dt) AS (
    VALUES (DATE '2026-08-01'), (DATE '2026-08-02'), (DATE '2026-08-03')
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

<!-- drill: window-midnight -->

## 同一个排序时间，累计值为什么会一起跳

同一分钟收到了两笔支付。若窗口只按分钟排序，两笔就出现同一个排序值。PostgreSQL 中带 `ORDER BY` 的默认窗口框架会包含和当前行排序值并列的行。做逐笔余额时，如果同一分钟第一笔应显示 20 元、第二笔显示 50 元，应先定义它们的先后顺序，再用 `ROWS` 指定逐行范围。注意窗口内部排序只管参与计算的顺序，界面上的展示还要有外层 `ORDER BY`。

可以直接跑这一小段模拟查询。两笔北店交易发生在同一分钟，序号用来描述本样本内可信的先后。代码同时保留两种累计，在同一份输入中观察差异。

~~~course-sql windows-2
WITH payments(shop, paid_at, event_no, amount) AS (
    VALUES ('北店', TIMESTAMP '2026-08-01 10:00:00', 1, 20),
           ('北店', TIMESTAMP '2026-08-01 10:00:00', 2, 30),
           ('北店', TIMESTAMP '2026-08-01 10:01:00', 3, 15),
           ('南店', TIMESTAMP '2026-08-01 10:00:00', 4, 9)
)
SELECT shop, event_no,
       SUM(amount) OVER (PARTITION BY shop ORDER BY paid_at) AS time_total,
       SUM(amount) OVER (
           PARTITION BY shop ORDER BY paid_at, event_no
           ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
       ) AS row_total
FROM payments
ORDER BY shop, event_no
~~~

北店的 `time_total` 是 50、50、65 元，`row_total` 则是 20、50、65 元。南店两列都是 9 元。事件 ID 如果只是随机生成的字符串，可以用于确定同一时刻结果的展示顺序。如果业务要求复现真实发生先后，次级排序还需要可信的来源序号。

<!-- drill: windows-extra-frame -->

## 独立练习：先验分组，再取每店前三

门店 A 有四笔实收，金额依次是 80、80、60、20 元；门店 B 有两笔，分别是 95、40 元。运营要查每家店金额最高的三笔，平手按订单号排序。先用 `PARTITION BY shop_id` 保证每家店从 1 开始，再用 `ORDER BY amount DESC, order_id` 定义稳定名次。将编号放进 CTE，最后筛 `row_no <= 3`。预期取 A 的 80、80、60 与 B 的 95、40，一共五笔。若漏掉按门店分区，就只留三笔全平台的最高单。若改成按金额的 `DENSE_RANK`，A 的四笔都会属于前三个不同金额。

要解释同一条数据在明细览和指标页的不同位置，先确认用户想按前三行、前三个不同金额，还是包括某名次的所有并列。再选两笔金额正好卡在边界的练习订单，让人手算。最终记下排序键、分区键和名次筛选顺序。拿样例改动一次输入行的顺序，若业务次级键已定义，结果仍能复现。

<!-- drill: windows-extra-partition -->

发布日报前还可以专门验前一日为零这一种边界。用日轴样例补上 2 日的明确零成交，3 日金额仍是 120。3 日的前一日金额此时真的是 0，可显示新增 120 元，百分比则因没有非零基线而留空。在旁边补一个状态字段区分「缺少前一日记录」和「前一日确认为零」。有了这个状态，值班同学知道应该查数据是否到齐，还是向运营解释百分比为什么没有数值。

延伸阅读 [PostgreSQL 窗口函数入门](https://www.postgresql.org/docs/16/tutorial-window.html) · [CTE 与分步查询](https://www.postgresql.org/docs/16/queries-with.html)
