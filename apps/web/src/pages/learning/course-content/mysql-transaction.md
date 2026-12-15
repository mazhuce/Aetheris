## 为什么两条写入要放到一次事务

配送余额从 A 转 30 分到 B。起初 A 为 100、B 为 50，转完应该 A 为 70、B 为 80，总额仍是 150。如果扣款 SQL 在自动提交下先完成，第二条加款前程序停止，系统可能只剩 120 分。把两项修改放进同一个事务，全部成功后 COMMIT，出现失败就 ROLLBACK。这里两张记录都必须存在，业务程序也应检查受影响行数。

~~~sql
START TRANSACTION;
UPDATE lab_balance SET balance_cent = balance_cent - 30
WHERE account_id = 1 AND balance_cent >= 30;
-- 应用确认恰好更新 1 行，再继续入账
UPDATE lab_balance SET balance_cent = balance_cent + 30
WHERE account_id = 2;
-- 应用确认恰好更新 1 行，否则回滚
COMMIT;
~~~

在自有测试库中可先建 `lab_balance(account_id INT PRIMARY KEY, balance_cent BIGINT NOT NULL)`。注释里的判断属于业务逻辑，直接执行整段 SQL 并不会让数据库自动替你确认。

<!-- drill: mysql-transaction-atomic -->

## 两个人什么时候看见不同结果

会话 A 启动事务，普通 SELECT 查到余额 100。会话 B 更新成 80 并提交，A 再用普通 SELECT 查。InnoDB 在 READ COMMITTED 下每次一致性读建立新的快照，第二次可看到 80。REPEATABLE READ 下，同一事务中的普通一致性读通常沿用首次一致性读建立的快照，第二次仍看到 100。事务开始操作与快照建立也不是同一个事件。可用 WITH CONSISTENT SNAPSHOT 在适用隔离级别下显式建立快照。

<!-- drill: mysql-transaction-snapshot -->

## MVCC 让查询使用它能看见的版本

MVCC 是多版本并发控制。更新时 InnoDB 能从 undo 记录构造之前的版本，普通一致性读根据视图判定哪份版本可见。这样一个会话的普通 SELECT 不必等每个更新事务先结束。但长事务可能使旧版本无法及时清理，增加历史积累及数据库压力。监控历史增长时，也要看同一时段长事务和吞吐变化，避免仅凭一个值判断根因。

<!-- drill: mysql-transaction-mvcc -->

## 普通查询和锁定读分别用于什么

普通 SELECT 重在一致性视图。要读余额并接着修改，可以按明确条件原子更新，也可以在需要锁住行的流程中用 SELECT ... FOR UPDATE。后者要根据实际当前记录加锁，不能假设读到与旧快照相同的值。使用它时开启事务确认锁的生命周期，避免拿着锁等待外部调用。

<!-- drill: mysql-transaction-lockread -->

## 隔离解决什么问题

脏读指读到其他未提交的修改。不可重复读指同一事务重查同一行，读到不同的已提交值。幻读从查询范围观察，关注第二次范围查出额外匹配行的现象。InnoDB 的普通一致性读与锁定读对这些现象的处理路径不同。报表需要几条查询都针对同个快照时，明确事务和隔离级别。不同数据库默认隔离也可能不同，不能直接复制开发环境的假设。

<!-- drill: mysql-transaction-rollback -->

## 自己在两个会话观察

初始化 A 为 100、B 为 50，令两边各使用独立的测试连接。A 在 REPEATABLE READ 事务第一次查 A，B 修改 A 为 80 并提交，A 重查和提交后再查。预期依次 100、100、80。恢复数据后用 READ COMMITTED 重做，普通查询依次为 100、80、80。最后在一个事务执行转账两条 UPDATE，但用 ROLLBACK 结束，再确认余额回到初始值。

## 给两个会话写清命令时机

先在测试会话 A 执行 `SET TRANSACTION ISOLATION LEVEL REPEATABLE READ`，再执行 `START TRANSACTION`。使用普通 SELECT 之后才切换到 B 修改并提交。如果 A 只是开始事务，却等 B 提交后才首次执行普通查询，A 的首次视图可能已经包含 B 的改动。这样得到 80 也符合隔离规则。重做时先在两边确认旧事务结束，再选 READ COMMITTED。每次记录「开始」「第一次读」「其他提交」「第二次读」的顺序，方便判断结果和默认会话配置是否吻合。然后写一条相反顺序的试验记录，在 A 第一次查询之前就让 B 提交。两种隔离级别的首次正常查询应都能读取 B 的新值。这样可以同时验证快照建立和快照沿用两个结论。

## 延伸阅读

- [MySQL 8.4 InnoDB 事务隔离级别](https://dev.mysql.com/doc/refman/8.4/en/innodb-transaction-isolation-levels.html)
- [MySQL 8.4 InnoDB 多版本控制](https://dev.mysql.com/doc/refman/8.4/en/innodb-multi-versioning.html)
