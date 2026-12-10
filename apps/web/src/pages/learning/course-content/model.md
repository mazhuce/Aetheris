## 先选业务过程，再定事实粒度

交易可以拆成下单、支付和退款三个过程。订单明细保留「一个订单的一项商品」、支付记录保留「一次支付尝试」、退款记录保留「一笔退款」。事实表记录发生了什么和可测量的值。商品、日期和店铺维度解释这些事实发生在什么条件下。把每行粒度、自然键、外键和可加字段写在表定义里，再画星型模型。

金额能否相加取决于币种与粒度。一组互不重叠的订单明细金额可汇总。余额属于某个时点，各天余额相加通常没有业务意义。成功率的分子和分母可以分别汇总，比例需要重算。

## 店铺属性变了，往日报表如何复算

只需保留当前值或纠正录错值时，可覆盖维度属性。需要按交易发生时的归属回算时，为每个维度版本保留代理键与生效区间。用 [生效日，失效日) 表示版本范围，并检查同一自然键的区间是否重叠或断档。

~~~sql
WITH shop_history(shop_id, shop_key, region, valid_from, valid_to) AS (
    VALUES (8, 81, '华北', DATE '2026-01-01', DATE '2026-06-01'),
           (8, 82, '华东', DATE '2026-06-01', NULL::date)
), order_fact(order_id, shop_id, business_date, amount) AS (
    VALUES (101, 8, DATE '2026-05-31', 100),
           (102, 8, DATE '2026-06-01', 200)
)
SELECT f.order_id, d.shop_key, d.region, f.amount
FROM order_fact f
LEFT JOIN shop_history d
    ON d.shop_id = f.shop_id
   AND f.business_date >= d.valid_from
   AND (f.business_date < d.valid_to OR d.valid_to IS NULL)
ORDER BY f.order_id;
~~~

101 应归到华北，102 应归到华东。若某笔订单匹配两个版本，要修复维度区间。没有匹配到维度时，保留并标注该事实，补齐维度后按约定回算。

## 把模型交给下一层使用

练习中从订单汇总出「业务日期 × 店铺」的销售表，再解释哪些字段聚合到了日报。上面的维度历史示例使用独立样本。系统题目主要检验分组粒度和日汇总，你可以把版本范围与关联条件作为项目建模说明。
