## 从资产目录找到可用数据

数据目录通常登记表和字段的含义、责任人、更新频率、访问范围、数据保留期和质量状态。句子「取订单表里的金额」至少需要把表、字段、币种、日期归属和是否含退款解释清楚。口径过期、更新未达标或没有明确责任人的数据，使用前应补充核实。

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
