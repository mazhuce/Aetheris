## 一条数据质量检查对应一条业务承诺

退换货日报承诺金额、日期与渠道回执一致。2 日预计 R1 40 元、R3 30 元，3 日 R2 10 元。若任务输出 2 日 40 元、3 日 10 元，日志显示成功却缺 R3。先问 R3 是尚未收到还是写入被过滤。完整性看输入清单和渠道回执，唯一性看退款主键，关联正确性看订单与维度的匹配，指标正确性看分渠道、日期和业务键的金额。

<!-- drill: warehouse-tests-contract -->

## 全局金额相等仍可能漏数

假设两个渠道各应有一笔退款，金额分别是 4000 和 3000 分。实际 R1 重复且金额被改成 3500 分，R3 整笔缺失。两边合计都是 7000 分，事件 ID 与渠道都不对。实际可先将每一侧按退款号聚合，再做全外连接比对。先聚合是为让重复行的计数显示出来，也避免关联再次乘法放大。下面 SQL 应输出 R1，预期 1 行、4000 分，实际 2 行、7000 分；R3 应输出预期 1 行、3000 分，实际 0 行、0 分。

~~~course-sql warehouse-tests-1
WITH expected(refund_id, amount_cent) AS (
  VALUES ('R1', 4000), ('R3', 3000)
), actual(refund_id, amount_cent) AS (
  VALUES ('R1', 3500), ('R1', 3500)
), e AS (
  SELECT refund_id, COUNT(*) AS qty, SUM(amount_cent) AS cents
  FROM expected GROUP BY refund_id
), a AS (
  SELECT refund_id, COUNT(*) AS qty, SUM(amount_cent) AS cents
  FROM actual GROUP BY refund_id
)
SELECT COALESCE(e.refund_id,a.refund_id) AS refund_id,
       COALESCE(e.qty,0) AS expected_rows, COALESCE(a.qty,0) AS actual_rows,
       COALESCE(e.cents,0) AS expected_cent, COALESCE(a.cents,0) AS actual_cent
FROM e FULL JOIN a ON e.refund_id=a.refund_id
WHERE e.qty IS DISTINCT FROM a.qty OR e.cents IS DISTINCT FROM a.cents
ORDER BY refund_id;
~~~

<!-- drill: warehouse-tests-net -->

## 区分缺失、未知和真实没有

全量覆盖发现某新商品分区有 500 单，其中 15 单暂缺维度，未知占比 3%。不能把这 15 单排掉，再说维度匹配率 100%。明细事实仍应纳入全站退款，分类报表在未知桶展示。商家维的可接受缺失量一般更低。门槛需要从业务和历史数据决定，关键主键重复、已确认渠道差额等可设为阻断；轻度晚到先告警，再追产物何时可修正。

<!-- drill: warehouse-tests-unknown -->

## 用业务规则抓住聚合掩盖的问题

一条订单商品买两件，分两次退货，每次一件。订单申请数量累计不得超过满足条件的已购数量，退款金额也要按业务认可的退款上限计算，运费补偿等特殊项要拆列或明确例外。验收数据包含正常的部分退、跨日二次退、驳回、纯换货、退款失败，以及新商品未知维度。能跑出总额只是一个观察，验收每个业务分支才有证据。

<!-- drill: warehouse-tests-cap -->

## 防止同名指标悄悄改含义

给「退款额」登记来源表、到账日期、业务时区、币种、排除状态、生效日期和维护方。当运营提出改成按申请日，旧口径与新口径可并排计算，差异按事件列清楚。上线前用固定样本与历史回放验证，发布消费者知道自己读哪一版。改动最少还要加一条跨午夜到账样本，检查新旧差异是预期变化。

<!-- drill: warehouse-tests-drift -->

## 自己写三个上线判定

渠道底账写着 R4 90 元、R5 60 元，数仓为 R4 90 元、R5 50 元、R6 10 元，三条状态均成功。合计都为 150，检查应报告渠道缺少 R6 与 R5 的差额 10 元。R4 无差异。写出哪条检查阻断发布：逐笔对账出现无来源事件或金额不一致，应阻断该版本。解释 R6 何时可放行：收到能解释其存在的授权来源，或确认它属于其他日期并从当前版本移出，再重新验收。

## 用有意的坏样本验证测试会失败

上线前把测试数据中的 R3 删除一份、给 R1 加一份重复，再在一个恰好位于零点的退款上更改业务日期。每次只改一项。检查应能分别报出缺号、重复键和跨日差额。若脚本只打印总金额，可能在重复与缺失金额相同的情况下全绿。测试报告可以记录「输入规则、预期行为、执行输出」而非一律写通过。此外应明确未知率的分母是所有有效到账事件还是进入某个渠道的事件。如果维度读取失败造成全部未知，是否还能放出正式报表应由约定决定；若只能发布临时版，系统必须标出范围与可预见的修订条件。

## 延伸阅读

[PostgreSQL 连接表达式](https://www.postgresql.org/docs/current/queries-table-expressions.html)
