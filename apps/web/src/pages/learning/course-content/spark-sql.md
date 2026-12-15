## SQL 文本到执行计划

报表说只取 8 月 1 日的数据，但每天扫描一个月的积累。要从 SQL 走到 `EXPLAIN` 才知道条件是否缩小了文件读取范围。Spark SQL 会先解析语句并绑定字段、类型和表，形成可解释的逻辑计划，再对可调整的算子做优化，选择能运行的物理计划。Catalyst 是负责这条优化链的重要组件。AQE 在部分计算运行后还可以依据真实统计重选某些策略。排查时同时保留输入版本、初始计划、完成后的计划和阶段指标。

<!-- drill: spark-sql-plan -->

## 选哪些列、读哪些目录、保留哪些行

Parquet 表按 `dt` 作为目录分区。查询只读取 `order_id` 和 `amount`，有机会利用列裁剪。用分区列的合适条件筛选某日，可通过分区裁剪跳过其他天。针对文件内容的过滤也可能下推给数据源，例如使用 Parquet 的统计跳过某些行组。三者解决的读取位置不同。没有声明表分区或者过滤表达式需要自定义函数时，应回到实际计划验证。计算过程中重新分区通常出现在 `Exchange`，和扫描时选哪些目录是两个时机。

~~~sql
EXPLAIN FORMATTED
SELECT shop_id, SUM(amount) AS total
FROM order_detail
WHERE dt = DATE '2026-08-01' AND paid = true
GROUP BY shop_id
~~~

这里用 Spark SQL 3.5，假设 `dt` 在表定义中是 DATE 分区列。查看扫描节点中类似 PartitionFilters、PushedFilters、ReadSchema 的项。具体显示取决于数据源和表类型。报表可能因多种原因变慢。如果扫描已少了很多，但运行耗时没变，继续找占主要时长的 Shuffle、排序或写出操作。

<!-- drill: spark-sql-prune -->

## 用订单的版本解决口径，再优化

原始表里同一订单可以上报多次。要算最终有效订单，先按订单号选最新版本，再检查它是否成功。先筛成功行会把后来取消的订单从候选中删掉，留下先前的「成功」记录，造成金额变大。如果业务日恒定且重跑只统计当天订单，可以按原始 `dt` 先选业务日。若 `dt` 定义为更新到达日，则需要找齐相应业务日的更新，再做目标分区重算。

<!-- drill: spark-sql-order -->

~~~sql
WITH ranked AS (
  SELECT order_id, shop_id, amount, paid,
         ROW_NUMBER() OVER (
           PARTITION BY order_id ORDER BY updated_at DESC, version DESC
         ) AS row_no
  FROM order_updates
  WHERE dt = DATE '2026-08-01'
)
SELECT shop_id, SUM(amount) AS total
FROM ranked
WHERE row_no = 1 AND paid = true
GROUP BY shop_id
~~~

本例假设每个订单的业务日期不会随更正变化，`updated_at` 与 `version` 可以确定最终记录。遇到同版本不同内容时记录冲突，由来源确认。优先用内置列函数表达逻辑，便于理解类型和计划中可见的过滤条件。UDF 适合确有自定义逻辑的场景，也要验证空值、异常和跨语言运行成本。解释这种选型时，从业务与执行两面各给一个证据。

<!-- drill: spark-sql-udf -->

## 独立练习

准备三笔订单的五条变更。北店 P1 早上成功 25 元，下午取消。北店 P2 先成功 30 元，后来改成成功 40 元。南店 P3 成功 7 元。按后一个样例应得到北店 40 元、南店 7 元。若把 `paid = true` 前移到 CTE，北店会变成 65 元。再给其他日期增加 1000 元的订单，正确日期仍合计 47 元。做两份对照记录，一份写执行计划确实只读目标日期的证据，另一份写清三笔订单的版本和有效性。

<!-- drill: spark-sql-aqe -->

为了让之后的同事重做这次排查，留下表的分区定义、读到的输入批次、查询参数及约定的结果字段。示例中的五条变更应保留为回归样本，每次调整过滤或关联后都要再验。检查结果时按门店、业务日拆分，再挑订单核对变更过程。很多查询的总额能碰巧相等，例如多算一条取消单同时漏算一笔同价支付，只有明细或分组检查才能发现。

对于扫描仍然很大的查询，可额外观察文件数和平均文件大小。很多小文件会让列举和打开成本增加，即使每个文件实际数据很少。若计划正常而写出产生大量极小文件，再检查写出分区的划分和落盘策略，并在下次扫描中验证改动收益。

延伸阅读 [Apache Spark SQL 与 DataFrame](https://spark.apache.org/docs/3.5.7/sql-programming-guide.html) · [执行计划说明](https://spark.apache.org/docs/3.5.7/sql-ref-syntax-qry-explain.html)
