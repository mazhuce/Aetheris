## NameNode 重启时在恢复什么

NameNode 的元数据包含路径、权限以及每个文件关联的块编号。磁盘上的 FsImage 保存某个事务位置的命名空间快照，Edits 保存此后创建目录、重命名等操作。启动时先加载镜像，再回放之后的日志。DataNode 随后上报自己持有哪些块，NameNode 据此恢复块位置视图。镜像、日志和块上报解决的分别是命名空间状态、增量变化和物理位置三个问题。

例如 FsImage 到事务 800，Edits 到 830。均完整的情况下，恢复要加载镜像，再回放 801 到 830，共 30 条。做一次 checkpoint 时会把能够合并的镜像和日志合成较新的镜像。如果新镜像到 824，下一次启动还需回放 825 到 830，共 6 条。

<!-- drill: hdfs-recovery-replay -->

## 为什么安全模式可以读却写不进

NameNode 刚启动时会进入安全模式，等待达到安全块比例和配置的其他退出条件。以 400 个参与统计的块为例，若门槛是 95%，至少 380 个块达到安全副本数才满足这一条件。现在只有 372 个，差 8 个。此时不能创建文件，已有数据在块可定位和可读取时仍能读取，块复制也不会在安全模式中启动。等达到门槛后还可能有延时，且人工开启的安全模式要按集群流程处理。

<!-- drill: hdfs-recovery-threshold -->

## Secondary NameNode 和 HA 是两回事

在有 Secondary NameNode 的传统部署中，它定期做 checkpoint，避免 Edits 长期积累。它不会自动接替 NameNode 提供服务。HA 部署可以有 Active 和 Standby NameNode。Active 提交命名空间更新，Standby 追读共享 edits，也接收 DataNode 的块信息。在常见 Quorum Journal Manager 部署中，编辑日志由一组 JournalNode 保存，提交需要多数。三个 JournalNode 要两个能形成多数。常见的自动切换由 ZKFC 配合 ZooKeeper 完成，Standby 切到 Active 前先同步所需日志。在 HA 中，Standby 也负责 checkpoint。

<!-- drill: hdfs-recovery-quorum -->

切换还要处理旧 Active。网络隔离时，旧进程可能仍活着。QJM 的写入控制能阻止旧 Active 继续写共享日志。部署还需按文档配置隔离措施，防止旧端继续对外造成影响。发生切换后，同时核对客户端使用的逻辑 nameservice、当前 Active 状态，以及原客户端是否重新连上。

<!-- drill: hdfs-recovery-cutover -->

## 看到异常，先把证据串起来

测试环境或有授权的只读检查如下。HA 的 `nn1` 是配置的服务 ID，应换成本集群的值。

~~~bash
hdfs dfsadmin -safemode get
hdfs dfsadmin -report
hdfs fsck /demo/parcel -files -blocks -locations
hdfs haadmin -getServiceState nn1
~~~

先看安全模式，再看存活节点和块汇报。副本少但仍有可用副本时，可能恢复；没有可用副本的缺块要查原节点、快照或备份。命名空间活着也不能凭空补出已丢失的最后一份数据。只有确认节点与数据状态并按运维流程处理，才决定是否干预安全模式。

<!-- drill: hdfs-recovery-symptom -->

## 自己写一份恢复记录

模拟一次重启。镜像到事务 120，日志到 128，400 个块中有 395 个达到安全副本数。门槛假设为 98%，其他退出条件已满足。写下回放条数、达到安全门槛的最少块数，以及是否马上能断言应用可写。答案是 8 条、392 块。比例达标，仍需看 NameNode 实际退出安全模式和客户端是否连到正确服务。若诊断显示 4 块只有一份，已有可读副本，计划是观测补副本进度并核对剩余容量。

## 逐次记录恢复到哪一步

检查时记录时间和连续变化。若在一分钟里存活 DataNode 从 20 增至 22，安全块从 372 增到 391，可能仍在等待节点完成块汇报。若连续不动并伴随部分节点挂载失败，要沿 DataNode 进程和磁盘找原因。修好存储节点后，再核对是否出现损坏块。在首次允许下游重跑之前，最好挑出曾经报错的几个具体文件，读取其内容并比对外部留存的行数或校验信息。仅在目录清单中重新看见文件名，无法确认该文件中每个块都可读。

## 延伸阅读

- [Apache Hadoop HDFS 架构与安全模式](https://hadoop.apache.org/docs/stable/hadoop-project-dist/hadoop-hdfs/HdfsDesign.html#Safemode)
- [Apache Hadoop HDFS HA 与 QJM](https://hadoop.apache.org/docs/stable/hadoop-project-dist/hadoop-hdfs/HDFSHighAvailabilityWithQJM.html)
