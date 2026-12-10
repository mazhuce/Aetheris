## 先把业务需求翻译成查询

运营问「最近一天哪个品类卖得多」。先确认业务日期、「卖得多」指件数还是金额，以及取消或逻辑删除的订单是否计入。打开教学表字段说明，找到 `dt`、`category`、`quantity`、`unit_price` 和 `is_deleted`。

一条订单原始记录可能是订单的某次同步版本。以下示例用来练过滤和聚合，针对原始行计算，正式日报还要先处理重复版本。

~~~sql
SELECT category, SUM(quantity * unit_price) AS sample_amount
FROM orders_raw
WHERE dt = DATE '2026-08-01'
  AND is_deleted = false
  AND quantity > 0
GROUP BY category
ORDER BY sample_amount DESC, category;
~~~

## 筛行、分组和空值

`WHERE` 先确定参与计算的记录；`GROUP BY` 改变结果粒度；`HAVING` 再按聚合值筛组。若希望保留销售额超过 1000 的品类，把 `SUM(quantity * unit_price) > 1000` 放到 `HAVING`。

`NULL` 表示未知。用 `IS NULL` 检查，用 `COALESCE` 在业务允许时补默认值。分析订单用户时，未知用户数、非空用户订单数和去重用户数是三种不同结果。写完查询，挑几条边界记录手算，再提交沙箱。
