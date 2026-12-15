## 从资产目录找到可用数据

数据目录通常登记表和字段的含义、责任人、更新频率、访问范围、数据保留期和质量状态。句子「取订单表里的金额」至少需要把表、字段、币种、日期归属和是否含退款解释清楚。口径过期、更新未达标或没有明确责任人的数据，使用前应补充核实。

<!-- drill: governance-unit -->

## 目录条目改到能够直接取数

例如售后团队需要按到账业务日查人民币退款。目录可记录「数据集 refund_event，一条成功到账退款一行」「amount_cent 采用人民币分」「paid_day 按北京时间从到账时间派生」「退款失败和申请中的记录不纳入」。另写上何时齐全、发布版本、负责人和质量报告位置。如果一个字段有效但最近一次数据未到齐，目录不能单靠表更新时间表示可用，应该把业务分区完成状态作为另一项记录。接手的人先查 1130 分如何解释，再判断按这张表能不能回答问题。

<!-- drill: governance-extra-catalog -->

## 例题：影响路径不等于受影响资产数

订单源表分别流向订单汇总和质量核查，两条路径都进入店铺看板。看板是一个受影响资产，但存在两条影响路径。这个例子还故意放入回路，递归时用已访问列表防止重复走入同一点。

~~~sql
WITH RECURSIVE edge(src, dst) AS (
    VALUES ('orders', 'order_daily'),
           ('orders', 'quality_report'),
           ('order_daily', 'shop_dashboard'),
           ('quality_report', 'shop_dashboard'),
           ('shop_dashboard', 'orders')
), walk(asset, depth, visited) AS (
    SELECT 'orders'::text, 0, ARRAY['orders']::text[]
    UNION ALL
    SELECT e.dst, w.depth + 1, array_append(w.visited, e.dst)
    FROM walk w
    JOIN edge e ON e.src = w.asset
    WHERE e.dst <> ALL(w.visited)
)
SELECT asset, MIN(depth) AS first_depth, COUNT(*) AS path_count
FROM walk
WHERE depth > 0
GROUP BY asset
ORDER BY first_depth, asset;
~~~

店铺看板的最短深度为 2，路径数为 2。实际影响评估还需写明直接依赖字段，给出上线顺序，避免把表级关系直接解释成字段级引用。

## 评估、兼容改造和复查

改列名或指标定义前，列出受影响的任务、报表、负责人和回归样例。可先并存新旧口径，逐项核对受影响度量，等消费方验收后再计划移除旧版。数据发生波动时同时检查更新时间、分区到达、质量分与下游诉求，再决定是临时告警还是要更正结果。

<!-- drill: governance-field -->

## 区分任务定义、运行与数据产物

每晚运行的退款清洗是一个任务定义。6 月 8 日 03:00 与 06:00 的重跑是两次运行。它们读到不同输入批次，并可能写不同产物版本。血缘演示画出任务前后的表关系，真实排查还要找对应运行的业务日期和版本。旧任务曾读取某列，不意味着新版还读。若资产关联记录只有表级，检查计划或实际查询得到列级证据，再确定变更影响。缺证据要留给负责人核查，不可直接判成无影响。

<!-- drill: governance-extra-run -->

## 让口径的过渡期可检查

财务新接口要把金额从「元」改成「分」，旧报表仍按元读取。并排提供 amount_yuan 与 amount_cent 两个明确单位的字段，或按现有接口版本发布。用 12.35 元与 0.01 元两个样本对照，分应为 1235 与 1。记录变更生效业务日期，逐个下游核对字段与格式。若有某个消费方把新分值当元读，应暂停切换或退到旧视图，确认没有将错误金额发送到其他层。迁移完成是消费方的使用证据齐了，而非新列出现在表中。

<!-- drill: governance-extra-contract -->

## 自己列出一次影响范围

源订单金额进入日报总额与异常对账；两者都被店铺看板读取。一个邮件工作流还从看板导出每日汇总。源字段更正时，列出可见下游资产、直接消费对象和回归用例。答案是四个下游资产，日报与对账是两个直接对象，看板和邮件是传播影响。针对每条路径比较旧版和新版金额，验证邮件使用的是新看板版本。若看板还使用来源金额格式化标签，该字段变化同样要另行测试。

## 延伸阅读

[OpenLineage 的任务定义、运行和数据集模型](https://openlineage.io/docs/spec/object-model/)
