## 一对多关系拆成什么样

一家配送站有多个运单，一单可能有多次收费。站点名称是站点属性，费用和渠道流水是收费属性。把所有信息写在一张明细表，每改一次站点名字就要改很多行，容易留下不一致。事务系统可以拆为站点、运单、收费三张表，用稳定的键串起。报表若需要还原历史名字，可在数仓存历史维度或有明确生效范围的快照。两种模型分别服务在线更新与历史复算。

<!-- drill: mysql-design-grain -->

## 让数据库承担能表达的约束

下面两表用内部运单键关联，以「渠道 ID + 渠道流水」限制重复收费，允许一个运单分两次扣款。示例表只存扣款，若退款也同表，约束和事件类型需要另设计。该示例在自有测试库运行。

~~~sql
CREATE TABLE lab_parcel (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  parcel_ref VARCHAR(32) NOT NULL UNIQUE
) ENGINE=InnoDB;

CREATE TABLE lab_charge (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  parcel_id BIGINT NOT NULL,
  channel_id INT NOT NULL,
  receipt_ref VARCHAR(32) NOT NULL,
  amount_cent BIGINT NOT NULL CHECK (amount_cent >= 0),
  UNIQUE (channel_id, receipt_ref),
  FOREIGN KEY (parcel_id) REFERENCES lab_parcel (id)
) ENGINE=InnoDB;
~~~

外键约束能防止引用不存在的运单。金额 CHECK 验证允许范围。只写 CHECK(amount_cent >= 0) 时，NULL 表达式结果未知，仍需 NOT NULL 禁止缺失。唯一键和内部主键分别担当业务去重与稳定引用。

<!-- drill: mysql-design-constraints -->

## 写入两次收到一样的消息怎么办

B01 渠道流水 008 在队列里被重发。若已记录金额 90 分，重复消息也写 90 分，可借唯一键和明确的幂等处理确认已存在。若同键到达 900 分，则要记录冲突并按上游约定核查版本。用简单覆盖会掩盖错误。若用 MySQL 的 ON DUPLICATE KEY UPDATE，还要考虑它可由表的主键或唯一索引冲突触发，而非任意指定一个冲突目标。

<!-- drill: mysql-design-idempotent -->

## 给写入和读取各设计一条检查线

在线表要处理修改清晰、引用可靠的业务状态。数仓常保留事件和历史上下文，再产出按日与站点的汇总。创建索引前列出主要查询。按运单查看所有收费应能从 parcel_id 查；以渠道查询某笔，应使用 channel_id、receipt_ref 唯一键。需要跨天扫金额时，与其在高频业务表上无条件增加多个宽索引，不如实测索引成本并考虑把日报放到只读副本或数仓。

<!-- drill: mysql-design-read -->

## 变更让新旧写法有一段共存期

假设需要把金额从元的小数扩成以分存储。可以先增加兼容字段，写入时两边保持约定，再用历史数据按批回填。比较业务键计数、行级差异和总额之后再切读。切换前保留可逆的旧读路径。MySQL 的在线 DDL 能力随操作、版本和引擎不同，需提前验证所需锁、磁盘空间和复制影响，不能把一个操作的结论套用到所有改表。

<!-- drill: mysql-design-migrate -->

## 自己写一份验收样本

运单 P1 有两个扣款。渠道 7 流水 001 金额 120，渠道 8 流水 001 金额 100。两条渠道流水号相同，但渠道不同，都可保留。再次发渠道 7 的 001，要么确认幂等，要么报告冲突，合计保持 220。尝试将渠道 9 的新流水写入不存在的运单，外键应拒绝。再检查零金额是否符合业务需求，示例约束接受 0，若不允许应明确改为大于 0。

## 按变更方向写失败样本

给设计文档加几条短例子。成功场景验证一单两笔、两个渠道同编号。失败场景验证同渠道重复编号、金额为负、引用缺失。再模拟结构变更执行到一半时客户端重启。若旧应用仍能写，必须说明兼容期怎样填充新字段以及回填是否可能覆盖新数据。用同一业务键检查转换前后金额，而不是仅比较行数。这里创建的是练习用的测试表，真实在线数据库的字段变更要根据实际数据量、可用维护窗口和预先验证的回退方式执行。

## 延伸阅读

- [MySQL 8.4 外键约束](https://dev.mysql.com/doc/refman/8.4/en/create-table-foreign-keys.html)
- [MySQL 8.4 CHECK 约束](https://dev.mysql.com/doc/refman/8.4/en/create-table-check-constraints.html)
- [MySQL 8.4 唯一键冲突写入](https://dev.mysql.com/doc/refman/8.4/en/insert-on-duplicate.html)
- [MySQL 8.4 InnoDB 在线 DDL 支持](https://dev.mysql.com/doc/refman/8.4/en/innodb-online-ddl-operations.html)
