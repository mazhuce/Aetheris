## 先把业务需求翻译成查询

早上九点，店长问「昨天卖得最好的是哪样东西？」先别打代码。六个小面包可能比两盒蛋糕卖得多，两盒蛋糕却可能收的钱更多。你需要追问「按件数还是按金额？退掉的算吗？」这一章用四行小票，从看懂表开始，一步步算出答案。

### 先认识一张表

数据库可以存放许多表。把一张表想成一页有固定表头的表格。横着看一行，得到一条记录。竖着看一列，得到同一类信息。SQL 是向数据库提出问题的语言。写一条查询，数据库把满足条件的行和你要看的列组成一张结果表。

| order_id 订单号 | category 品类 | quantity 件数 | unit_price 单价（元） | is_deleted 已删除 |
|---|---|---:|---:|---|
| A01 | 面包 | 3 | 8.00 | false |
| A02 | 蛋糕 | 1 | 32.00 | false |
| A03 | 面包 | 2 | 8.00 | false |
| A04 | 蛋糕 | 2 | 32.00 | true |

四行都发生在 8 月 1 日。这里一行代表一张只卖一个品类的小票。`false` 表示否，`true` 表示是。先看最后一列，把作废的小票划掉，再看留下的几张小票。

<!-- drill: sql-ticket -->

### 第一条 SQL 只做一件事

~~~sql
SELECT category, quantity
FROM tickets;
~~~

`FROM tickets` 表示去名叫 tickets 的表取数。`SELECT` 后面列出要看的列，用英文逗号分隔。末尾的分号表示一句话结束。结果有四行两列，作废那张也在，因为还没给筛选条件。这里 tickets 是上面的小表，项目实训使用的是题面指定的表名。

先把小表和查询写在一起。在 PostgreSQL 里，下面这段可以单独运行。`VALUES` 括号里每组数据代表一行，`WITH` 让你给这四行起一个只在本条查询中有效的名字。先读最后四行，暂时不用记住怎么造表。

~~~course-sql sql-1
WITH tickets(order_id, category, quantity, unit_price, is_deleted) AS (
  VALUES ('A01','面包',3,8.00,false), ('A02','蛋糕',1,32.00,false),
         ('A03','面包',2,8.00,false), ('A04','蛋糕',2,32.00,true)
)
SELECT order_id, category, quantity * unit_price AS amount
FROM tickets
WHERE is_deleted = false
ORDER BY order_id;
~~~

`WHERE` 留下条件成立的行，`*` 在这里做乘法，`AS amount` 给算出来的列起名，`ORDER BY` 指定显示顺序。你应该看到 A01、A02、A03，对应 24、32、16 元。把条件换成 `is_deleted = true`，只会看到 A04 的 64 元。查询没有删除任何原始记录。

<!-- drill: sql-amount -->

## 从三张小票到两行结论

店长想知道各品类的金额。把同一品类的小票摆在一起，用 `SUM` 加起来，这就是分组汇总。下面沿用同一份小票。可以直接运行，看看结果比上一段少了几行。

~~~course-sql sql-2
WITH tickets(order_id, category, quantity, unit_price, is_deleted) AS (
  VALUES ('A01','面包',3,8.00,false), ('A02','蛋糕',1,32.00,false),
         ('A03','面包',2,8.00,false), ('A04','蛋糕',2,32.00,true)
)
SELECT category, SUM(quantity) AS units,
       SUM(quantity * unit_price) AS amount
FROM tickets
WHERE is_deleted = false
GROUP BY category
ORDER BY amount DESC, category;
~~~

面包 5 件、40 元，蛋糕 1 件、32 元，合计 6 件、72 元。`DESC` 表示从大到小。如果两个品类金额一样，则按品类名排序。要只看合计超过 35 元的品类，在 `GROUP BY` 与 `ORDER BY` 之间加 `HAVING SUM(quantity * unit_price) > 35`。结果只剩面包。

<!-- drill: sql-group -->

## 筛行、分组和空值

再加一列会员号。三张有效小票里，A01 和 A03 的会员号相同，A02 没填。`NULL` 表示没有值。`COUNT(*)` 数行，`COUNT(user_id)` 只数填了会员号的行，`COUNT(DISTINCT user_id)` 把重复的非空会员号只算一次。会员号没填，不能据此断定这位客人从未来过。要找出像 A02 这样没有会员号的小票，用 `WHERE user_id IS NULL`。`NULL` 代表未知，不能像数字一样直接用等号比较。

<!-- drill: sql-null -->

## 试着读一条报错

在上面的示例中点击「修改 SQL」，把最后一段 SELECT 里的 `quantity` 改成 `qty`，再运行。查询会提示列不存在。先看开头给样本起的字段名，确认是输入列拼错了，还是把计算后才有的别名提前拿来用了。改回原名，再运行一次。排查时一次只动一个地方，才能知道具体是哪处修改让结果恢复。

英文单引号用来包住文字，例如 `'面包'`，列名直接写 `category`。只查面包时，可以在原来的筛选条件后加 `AND category = '面包'`。只留下一个品类后，核对一下金额和原来面包那一行是否相同。

<!-- drill: sql-quote -->

## 自己做一次，再进系统实训

把 A03 从 2 件改成 1 件，暂时别看答案。现在按件数、按金额排序各是谁第一？用每张小票的金额加一次，再按两个品类的金额加一次，两边该相等。

**核对**　面包 4 件、32 元，蛋糕 1 件、32 元。面包件数第一，金额并列。总额是 64 元。若你算出 128 元，多出的 64 元恰好是作废那张，先查筛选条件。

接下来点本章的「系统实训」，先做「查一天的订单金额」。看题目要求的日期、表名、输出列和顺序，写完提交判分。系统的 `orders_raw` 中同一订单可以有多个版本，题目让你查原始记录时先保留它们。到了成交日报项目，再学怎样选出每单的最终版本。

[延伸阅读 · PostgreSQL 查询表](https://www.postgresql.org/docs/current/tutorial-select.html)
