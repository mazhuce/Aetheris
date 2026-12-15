## 财务为什么觉得余额跳了一次

一个积分账户期初有 100 分。9 点增加 20 分，随后同一秒内发生一笔扣 30 和一笔加 10。系统保存了流水顺序 1、2、3。按发生顺序，三次交易后的余额是 120、90、100。如果只按秒级时间排，最后两条记录时间相同，逐笔结果可能不符合预期。

**余额是时点值，变动是期间值。** 加总所有变动再加期初可以得到期末，三个时点的余额直接相加没有这里需要的业务含义。做题时先把这两类列分开。

<!-- drill: sql-balance-start -->

## 用同一批样本看两种窗口

~~~course-sql sql-balance-1
WITH ledger(uid,seq,at_sec,delta) AS (
  VALUES ('U',1,0,20),('U',2,1,-30),('U',3,1,10)
)
SELECT seq, at_sec, delta,
       100 + SUM(delta) OVER (PARTITION BY uid ORDER BY at_sec) AS by_time,
       100 + SUM(delta) OVER (
         PARTITION BY uid ORDER BY at_sec,seq
         ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
       ) AS balance
FROM ledger ORDER BY seq;
~~~

`by_time` 一列为 120、100、100。对于这个带排序的聚合窗口，默认范围延伸到当前排序值的同伴行末尾，同一秒的两笔一起进入计算。`balance` 明确指定逐行累加，还加入了可反映实际顺序的流水序号，得到 120、90、100。只写 ROWS 不补完整排序字段，依然无法保证同秒两笔按需要的顺序处理。

拿第二笔在纸上算一次。`PARTITION BY uid` 让账户独立。时间只有一秒级，第二笔与第三笔拥有同一个排序时间，所以只按时间的累计会在第 2 行就纳入两笔。把可信流水号加进窗内排序，并限制范围到当前行，才能让这行只消费前两笔变动。最末的 `ORDER BY seq` 负责展示，它不能替代窗内部的计算顺序。

<!-- drill: sql-balance-peers -->

## 然后把“最近七天”写准确

业务还想看每天向前七个自然日的积分变化。先想一个极端样本，只有 1 日增加 80，6 日增加 20，8 日扣 5。以 8 日结算，最近七天是 2 日至 8 日，结果为 15。若写最近七行，三行都会被包含，结果是 95。

~~~course-sql sql-balance-2
WITH changes(dt,delta) AS (
  VALUES (DATE '2026-08-01',80),(DATE '2026-08-06',20),(DATE '2026-08-08',-5)
)
SELECT dt,
  SUM(delta) OVER (ORDER BY dt ROWS BETWEEN 6 PRECEDING AND CURRENT ROW) AS last_rows,
  SUM(delta) OVER (ORDER BY dt RANGE BETWEEN INTERVAL '6 days' PRECEDING AND CURRENT ROW) AS last_week
FROM changes ORDER BY dt;
~~~

在日期上用 RANGE 定义六天前到当天，可以按日历间隔取已有记录。它不会为没有数据的日子凭空造一行。要给每天画趋势线或按固定天数求平均，还需要日期表和完整性检查。

按原数据从三个观测日检查七日金额。1 日只有本日记录，得到 80。6 日仍覆盖 1 日，两笔相加为 100。8 日的窗口从 2 日起，1 日的 80 离开范围，只合计 6 日和 8 日，得到 15。按最近若干行的版本里，8 日前只有两行，即便 1 日相隔很远，也会参加计算。这说明数据缺日时，两种窗口的差异会直接改变报表金额。

<!-- drill: sql-balance-range -->

## 没有交易，和流水没到

完整性校验告诉你 7 日确实没有积分变化，可以在日期表补一行 0。若源端当日文件尚未到达，则应将那天标记为待确认。否则七日平均会因为错误补零而下降。对余额来说，没有交易的日期沿用前一天期末余额，不能把余额补成 0。

<!-- drill: sql-balance-zero -->

## 输出起点常常晚于输入起点

想交付 8 月 1 日起的每日七日变化，输入最早需要读到 7 月 26 日。先在内层保留足够历史并算出窗口，外层才筛 8 月。逐笔余额则要有边界前的期初，或者读取更长历史算出它。

正式交付可以用另一个账户做回归，防止窗口意外跨账户累计。假定期初 50 分，先扣 4 再加 10，两个时点应为 46、56，期末也等于 50 加上净变动 6。若只有期末对得上，还应核对每一步流水顺序与累计。涉及迟到更正时，标出最早受影响的时点，之后的逐笔余额都可能需要重算。

<!-- drill: sql-balance-repair -->

**改数据验证**　给第二个查询增加一条 7 日的 10 分。8 日的七日变化应为 25。若改的是 1 日的 80 分，8 日这列不应变化。把结论写成一句检查规则，之后可用来验收滚动指标。

[延伸阅读 · PostgreSQL 窗口计算范围](https://www.postgresql.org/docs/current/functions-window.html)
