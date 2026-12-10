## 先写出每张表的一行是什么

订单明细可能一单多行，支付表一行是一次支付尝试，退款表一行是一次退款。关联前写下各表的业务键、可空字段及预期匹配方向。字典表在连接键上通常只有一行，支付流水在订单号上可以有多行。

## 用一单两笔流水试算

订单 A 的应付金额为 100，成功支付分别为 60 和 40。直接按订单号连接后求和，应付金额会变成 200。再连接三笔退款时，支付和退款组合会重复展开。先把各明细表分别汇总到同一粒度，再连到订单粒度的基表。

~~~sql
WITH payment_by_order AS (
  SELECT order_id, SUM(amount) AS paid_amount
  FROM payments
  WHERE order_id IS NOT NULL AND pay_status = 'SUCCESS'
  GROUP BY order_id
)
SELECT order_id, paid_amount
FROM payment_by_order
ORDER BY order_id;
~~~

## 关联后核对什么

比较关联前后的行数、不同业务键数量和金额。保留左表全部用户做注册转化时，把右侧有效订单条件写进匹配逻辑。单独检查未匹配记录，区分订单还未同步、外键缺失、日期范围不一致等原因。
