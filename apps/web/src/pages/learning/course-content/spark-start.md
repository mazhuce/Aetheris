## 一张日报为什么要分开算

门店订单每天落一份文件。小样本在笔记本上读一遍就够，扩到几十亿行时，可以让多个工作进程分别扫描一部分记录，最后再合计。Spark 把计算安排到多个可以并行执行的分区。一个分区是交给一项任务处理的数据切片。它可以来自文件的一段，也可以由上一步重分布生成。磁盘文件数、表目录分区数和运行时分区数各有自己的含义。先看任务实际读了多少数据，再判断能同时启动多少任务。

**Driver** 是应用的协调进程，负责组织执行计划、安排任务和收集状态。**Executor** 是应用使用的工作进程，执行任务并可在本机保存缓存或中间数据。同一 Executor 可以拥有多个可用的任务槽位。集群管理器负责分配资源，例如 YARN 或 Kubernetes。集群模式下 Driver 的位置需要结合部署方式确认。笔记本上的 `local[2]` 可用于练习，它让单机本地环境有两个工作线程槽位。

<!-- drill: spark-start-roles -->

## 从一条语句看到一次计算

RDD 可以想成一组分散在不同分区的数据和它们的计算方法。拆分后，每个工作线程先处理自己的那份。DataFrame 给每一列加了名字和类型，Spark SQL 可以利用这些结构信息调整筛选、合并与读取方式。做订单表的筛选、关联和汇总，通常从 DataFrame 或 SQL 起步。遇到需要理解底层分区和依赖的场景，RDD 示例更容易把运行过程画出来。

下面是 PySpark 3.5 的笔记本示例。假设设备已有 Python、Java 和 PySpark。创建四条商家交易，其中一条取消。筛选与汇总先描述要做什么，`collect()` 才请求执行并把结果取到 Driver。只有两行的已知结果适合取回本机，大结果应写到目标存储。

~~~python
from pyspark.sql import SparkSession
from pyspark.sql import functions as F

spark = SparkSession.builder.master("local[2]").appName("store-sales").getOrCreate()
sales = spark.createDataFrame(
    [("北店", 20, True), ("北店", 30, True), ("南店", 15, True), ("南店", 90, False)],
    ["shop", "amount", "paid"]
)
report = sales.where("paid").groupBy("shop").agg(F.sum("amount").alias("total"))
print([(row.shop, row.total) for row in report.orderBy("shop").collect()])
spark.stop()
~~~

<!-- drill: spark-start-lazy -->

## 在纸上划出输入、过程和结果

假设第一个分区读到北店 20、南店 15，第二个读到北店 30、南店 90（取消）。两个任务都能先独立判断各自订单是否支付。汇总时，北店 20 和 30 要聚到一起才能得出 50。南店只剩 15。最终日报按门店一行。请区分两个检查：订单有效性由字段决定，分区归属由物理执行决定。同一家店在输入中可以分散在多个分区，汇总才把同一业务键的有效数据合起来。

<!-- drill: spark-start-split -->

重启失败的任务可能使那份计算执行第二次。因此把外部扣款、发短信或手写插入数据库放到每条记录的 Python 处理函数里，会把计算重试变成业务重复。报表任务一般在末端采用标准写入接口，再根据产出方式选择按业务日覆盖或按业务键合并。验收时固定输入，把预期门店、金额和有效行数写成对账清单。

<!-- drill: spark-start-retry -->

## 独立练习

保留上面四条数据，给北店增加一条 15 元的已支付订单，给南店增加一条 100 元的取消订单。先在纸上写出预期，再修改输入运行。北店应是 65 元、南店 15 元，总计 80 元。用筛选结果的 `count()` 检查有效订单数应为 4。随后把本地槽位从 2 改为 1，同样核对两家店和总额。如果只变化了运行时间，这说明计算资源和业务口径是两件事。没有环境也可以画两列分区，逐行算出同一个答案。

<!-- drill: spark-start-reuse -->

如果关掉 Notebook 后，运营还要查上周的门店日报，就把产物写入双方都能读取的位置。登记输入业务日、运行批次、成功完成时间和负责核对的人。一份保存了查询命令的脚本可以让同事重算，一份带业务日期的结果表则让同事直接查看。当存储里已经有同一天结果时，先确认如何生成新版本以及是否要替代旧版。

延伸阅读 [Apache Spark 集群模式概览](https://spark.apache.org/docs/3.5.7/cluster-overview.html) · [RDD 编程指南](https://spark.apache.org/docs/3.5.7/rdd-programming-guide.html)
