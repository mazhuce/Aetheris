## 等待和死锁要先分开

在自己的测试库准备两条余额记录。事务 A 已锁住账号 1，事务 B 更新账号 1 时会等待。如果 A 最终提交，B 可以继续。这是锁等待。死锁至少存在循环依赖。比如 A 锁 1 后需要 2，B 锁 2 后需要 1，两者互等。开启默认的死锁检测时，InnoDB 会找出环并选一个事务回滚，让另一方继续。应用要处理被回滚的事务，不能检查末尾一条 SQL 成功就假定前面都执行了。

<!-- drill: mysql-lock-cycle -->

## 在两个测试会话实测

在前章样例初始化两行。严格按 A1、B1、A2、B2 执行。A2 会等待，保持 A 的连接并切换到 B 执行 B2。死锁事件后提交仍有效的事务，另一边确认已回滚。余额值用于演示，真实转账还需同时扣减和增加。

~~~text
A1: START TRANSACTION; UPDATE lab_balance SET balance_cent=101 WHERE account_id=1;
B1: START TRANSACTION; UPDATE lab_balance SET balance_cent=51 WHERE account_id=2;
A2: UPDATE lab_balance SET balance_cent=52 WHERE account_id=2;
B2: UPDATE lab_balance SET balance_cent=102 WHERE account_id=1;
~~~

改成两个事务都按账号 1 再账号 2 的顺序获取锁。B 如果拿不到 1，也还没有持有 2，A 通常能完成它的两步。判断修复是否有效，要看不同请求路径是否都遵守顺序，并保留有限重试以处理其他路径上的死锁。

<!-- drill: mysql-lock-order -->

## 索引怎样影响行锁的范围

InnoDB 的记录锁加在索引记录上。等值查已存在的唯一索引键，通常只需锁命中的那条索引记录。范围查询或非唯一索引搜索在 REPEATABLE READ 下可能用 next-key lock，它是索引记录锁与其前方间隙锁的组合。比如已有键 10、20、30，锁定读扫描一段范围时可能连部分间隙一起保护，以防其他写入在锁保护的区间插入符合条件的行。锁住的细节由索引访问路径、语句、隔离和实际记录分布决定。

<!-- drill: mysql-lock-range -->

## 如何找到谁在阻塞

使用已有权限的自有环境查询 Performance Schema。这里给出一个只读入口。

~~~sql
SELECT REQUESTING_THREAD_ID, BLOCKING_THREAD_ID
FROM performance_schema.data_lock_waits;

SHOW ENGINE INNODB STATUS;
~~~

前者帮助找等待线程到阻塞线程的边，后者可查看最近检测到的死锁。取到线程 ID 后再查事务开始时间和对应查询。睡眠连接也可能一直保持未提交事务及其锁。若问题涉及改表，再核对 metadata_locks，DDL 等待可能是表定义层的元数据锁，而非记录锁。

<!-- drill: mysql-lock-wait -->

## 重试前把事务范围想清楚

死锁后通常按应用幂等设计从事务入口有界重试。锁等待超时默认可能只回滚当前语句，之前在同一事务的写入仍需显式处理。若业务规定两次更新绑在一起，收到任意失败先回滚当前事务，再由业务入口决定重试。把邮件发送和第三方请求放在持锁区段，会拉长等待，也容易被重试重复触发。

<!-- drill: mysql-lock-retry -->

## 自己画等待图

假设 A 持有 10 等待 20，B 持有 20 等待 30，C 持有 30 等待 10。在纸上画出 A→B→C→A，指出各边对应哪把锁。如果 C 回滚，30 被释放，B 能推进，B 提交后 A 也能推进。再把 C 改成只是执行普通读，不等待任何锁，图成为 A→B→C 的链，原因是 C 事务未及时结束，等待本身不能证明有死锁。

## 用一组指标判断修复后是否更稳

为示例选相同的账户数和转账总量，在测试环境分别跑逆序和同序获取锁。比较成功数量、失败重试次数、事务最长时间和余额合计。只看死锁数量可能漏掉另一种情况：虽然没有形成环，等待仍长到影响服务。若两个高频交易都抢同一个账户，要比较是否能缩短事务、减少重复查询，或用可靠的业务顺序处理。同一份收款回执是否对应一次入账，也要与查询吞吐分别验收。写清用于复查的时间范围和阻塞事务编号。

## 延伸阅读

- [MySQL 8.4 InnoDB 锁](https://dev.mysql.com/doc/refman/8.4/en/innodb-locking.html)
- [MySQL 8.4 InnoDB 死锁](https://dev.mysql.com/doc/refman/8.4/en/innodb-deadlocks.html)
- [MySQL 8.4 数据锁等待视图](https://dev.mysql.com/doc/refman/8.4/en/performance-schema-data-lock-waits-table.html)
