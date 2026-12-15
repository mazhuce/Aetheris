## 先规定一行代表什么

用自有 MySQL 8.4 测试库做一张收款明细表。每行是一次渠道确认的扣款。同一运单可以分两次付费，唯一性要落在渠道流水号而非运单号上。用内部自增编号定位行，外部流水号用字符串保存，保留前导零。金额用整数分，写入和展示统一单位。发生时间约定用协调世界时 UTC，报表另外计算业务时区的日期边界。

~~~sql
CREATE TABLE lab_receipt (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  receipt_ref VARCHAR(32) NOT NULL UNIQUE,
  parcel_ref VARCHAR(32) NOT NULL,
  amount_cent BIGINT NOT NULL,
  paid_at DATETIME(6) NOT NULL,
  channel VARCHAR(16) NULL
) ENGINE=InnoDB;

INSERT INTO lab_receipt
  (receipt_ref, parcel_ref, amount_cent, paid_at, channel)
VALUES
  ('0008', 'P01', 1250, '2026-06-01 00:00:00', 'CARD'),
  ('0009', 'P01', 750, '2026-06-01 00:02:00', NULL),
  ('0010', 'P02', 2400, '2026-06-02 00:00:00', 'BANK');
~~~

这里规定 `receipt_ref` 在当前表全局唯一。如果各渠道会生成一样的编号，应改为业务认可的组合唯一键，比如渠道提供方加流水号。若渠道是业务键组成部分，它就应当能稳定取得，避免 NULL 使唯一性语义不符合预期。

<!-- drill: mysql-key -->

## 类型和空值影响什么

业务侧说编号都是数字，数据库仍可用字符串。把 0008 和 8 存成整数会变成同一个值。整数分适合两位小数的货币约定，若系统需要多种货币和不同精度，要存币种并设计对应的精确表示，避免加总不同币种。MySQL `DECIMAL` 保留精确十进制数。金额比较和对账通常不使用近似的 `FLOAT` 和 `DOUBLE`。

渠道 NULL 表示缺失。两条 6 月 1 日的记录中，`COUNT(*)` 返回 2，`COUNT(channel)` 返回 1。缺失渠道不意味着扣款未发生。金额若也放宽为可空，`SUM` 会跳过 NULL，报表就应另外报告缺失金额行数。

<!-- drill: mysql-null -->

## 过滤时间时写出起点和终点

测试数据使用 UTC。查 UTC 日 6 月 1 日时，用大于等于 1 日零点且小于 2 日零点。2 日零点那条正好落在次日。若业务日按 UTC+8，6 月 1 日的 UTC 范围是 5 月 31 日 16:00 到 6 月 1 日 16:00。转换要和落库约定一致。MySQL 的 TIMESTAMP 和 DATETIME 对会话时区的行为不同，不能换一个列类型就假定旧数据和查询口径不变。

<!-- drill: mysql-time -->

## 把写入错误留在可核对的位置

唯一键能阻止重复写入。不宜为让任务跑完便把任意错误全部忽略。收到同一流水号的第二条消息时，先判断它是原样重发还是金额更正，再决定做幂等写入或拒绝异常版本。比较编号的大小写和重音符号是否相同还受 collation 影响。如果上游规定区分大小写，需要在目标列或比较规则中明确，而且要用两个只差大小写的样本验收。

<!-- drill: mysql-collation -->

## 在两个数据库之间怎么照搬

本项目 SQL 实训使用 PostgreSQL，这个示例使用 MySQL 8.4 的 InnoDB。PostgreSQL 自增列常用 identity，MySQL 示例用 AUTO_INCREMENT。PostgreSQL 常用 ON CONFLICT 指定冲突处理，MySQL 对应场景通常用 ON DUPLICATE KEY UPDATE，二者触发范围和写法需要分别阅读。简单的 SELECT、日期范围思想都可以迁移，建表、索引、写冲突和计划输出要在对应数据库重新验证。

<!-- drill: mysql-dialect -->

## 自己出一份核对表

对三行数据按 6 月 1 日 UTC 统计有效流水数、不同运单数、渠道缺失数和费用。答案依次为 2、1、1、2,000 分。再模拟一次收到 0010 的完全相同行。直接用原 INSERT 会触发唯一键冲突，之前已提交的 2,400 分没有增加。最后写出 6 月 1 日和 2 日的两个相邻半开区间，验证 2 日零点只落入后者。

## 从三行数据写出第一条核对查询

在自己的测试库执行。查到的费用、运单和缺失渠道是三个不同指标。对空结果，SUM 会返回 NULL。如果报表要展示零，还要加上「没有费用记录」这一组证据，避免把未到数据误当成确实没有流水。

~~~sql
SELECT
  COUNT(*) AS receipt_count,
  COUNT(DISTINCT parcel_ref) AS parcel_count,
  COUNT(*) - COUNT(channel) AS channel_missing,
  SUM(amount_cent) AS total_cent
FROM lab_receipt
WHERE paid_at >= '2026-06-01'
  AND paid_at < '2026-06-02';
~~~

先把一行的字段和值列出来，再口算四项。运行结果和手算不同时，先查日期条件，再查空值和业务键。还可以按流水号逐行汇总，定位差额来自哪一笔。

## 延伸阅读

- [MySQL 8.4 建表语法](https://dev.mysql.com/doc/refman/8.4/en/create-table.html)
- [MySQL 8.4 数据类型](https://dev.mysql.com/doc/refman/8.4/en/data-types.html)
