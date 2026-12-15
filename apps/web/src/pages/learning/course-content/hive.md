## 表定义和数据文件各在哪里

Hive 把表、列类型、分区和文件位置登记到 Metastore。HiveServer2 等服务接收查询，Hive 编译 HiveQL 并通过集群实际支持的执行引擎运行。数据文件可放在 HDFS 等存储里。改了目录或复制了文件，Hive 仍要按元数据和表属性找到并解释它。打开原始文件能看到数据，查询无结果时，应先确认自己查的是哪张表、哪个分区和对应的目录。

<!-- drill: hive-catalog -->

## 设计区分度合适的分区

持续收到配送费用，一行是一张运单。每天最常回查一次日结，有 30 天，每天 6 GiB。以业务日期分区，查询一天往往只扫描该日期目录关联的数据，例中是 6 GiB 而非共 180 GiB。任务过滤条件使用直接匹配分区列的写法。按运单号分区可能让每单形成一个目录，文件与元数据过于分散。

~~~sql
CREATE EXTERNAL TABLE parcel_fee_demo (
  parcel_id STRING,
  depot_id INT,
  amount_cent BIGINT
)
PARTITIONED BY (dt STRING)
STORED AS ORC
LOCATION '/training/parcel_fee_demo';
~~~

上面建立的是培训示例表。已生成且数据 schema 匹配的 ORC 文件，可以登记到具体分区位置。以下语句在自己的测试库和测试路径使用。已有分区可先 `SHOW PARTITIONS parcel_fee_demo`，再看分区位置。

~~~sql
ALTER TABLE parcel_fee_demo ADD IF NOT EXISTS
PARTITION (dt='2026-06-01')
LOCATION '/training/parcel_fee_demo/dt=2026-06-01';
~~~

<!-- drill: hive-prune -->

外部表生命周期通常独立于数据，删除表一般只移除元数据，外部表清理属性等会改变行为。托管表由 Hive 管理数据生命周期。看到陌生表时先用 `DESCRIBE FORMATTED` 核对类型、位置和属性，避免用删表验证猜想。

<!-- drill: hive-ownership -->

## 桶安排的是分区里面的数据

分区按业务值划目录。分桶按键的哈希把分区内的行分到有限组。门店 ID 有 80,000 个值，两天数据若都齐，要按天和门店两列分区可能产生 160,000 个分区。按天分区、按门店分 8 桶时，Hive 仍只管理两个日期分区，每天有 8 个逻辑桶。写入要遵守桶列、桶数和哈希规则。是否能利用分桶优化还与实际文件布局、查询计划和执行环境有关。DDL 里的声明不会自动重排之前写入的文件。

<!-- drill: hive-bucket -->

## 把分区变更做成可检查的动作

若 Hive 只缺一个已知日期，先核对目录、列定义和文件格式，再按表的约定登记分区。若分区早已存在但查不到新增数据，查分区注册的实际 LOCATION、访问权限和文件是否落到错误目录。不要把按日期覆盖改成全表覆盖。补数后取业务键、金额和日期范围对比，确认目标分区正确。

<!-- drill: hive-location -->

## 自己做一次布局和口径验收

画出三天各两个 ORC 文件的目录，分别是 6 月 1 日、2 日、3 日。设 2 日有三笔收费 300、500、200 分，3 日两笔 100、150 分。写出只扫描这两天的查询，并列出应见的分区、行数和金额。

~~~sql
SELECT dt, COUNT(*) AS rows_seen, SUM(amount_cent) AS total_cent
FROM parcel_fee_demo
WHERE dt IN ('2026-06-02', '2026-06-03')
GROUP BY dt;
~~~

结果应是 2 日 3 条、1,000 分，3 日 2 条、250 分。查询中分区过滤对应两个目录的四个文件。可在具备该样例的 Hive 测试环境执行，也可以画目录手算。

## 写数据和登记分区在交接时查什么

供应商可能先把文件放进当天目录，十分钟后才登记分区。若日报在二者之间启动，Hive 看不到目标日期。另一个方向也会失败，先登记分区但文件仍在上传，任务可能读到一部分数据。发布流程需要用明确的到齐记录或已完成的输入版本约束读取。值班应记录目录文件数、分区位置和该批次可用时刻，给下游明确的开始计算条件。

比方说日期为凌晨运营日的结算批次，总文件数是 16。三份文件暂存在父目录，分区登记的位置只看见其中 13 份。即使这时 Hive 查询能跑出一份日期正确的报表，也要先查缺的三个文件为什么还没提交。把分区重登记到父目录可能混入相邻日期。应等同日完整文件落地，再沿业务日与批次版本核对。

## 延伸阅读

- [Apache Hive 建表与分区](https://hive.apache.org/docs/latest/language/languagemanual-ddl/)
- [Apache Hive 加载与写入](https://hive.apache.org/docs/latest/language/languagemanual-dml/)
