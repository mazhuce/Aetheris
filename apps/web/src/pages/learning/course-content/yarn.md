## 从提交应用到开始计算

YARN 负责把集群的计算资源分给应用。ResourceManager 做集群级的分配和调度，NodeManager 在单个工作节点启动、监控容器并回报状态。YARN 容器可以理解为一次带资源配额的运行位置。ApplicationMaster（AM）属于一份应用，知道它要执行哪些任务。不同应用的 AM 可以实现不同的执行流程。

以 MapReduce 程序为例。客户端提交申请和启动所需材料，ResourceManager 为 AM 分配第一个容器，由相应 NodeManager 启动它。AM 注册后向 ResourceManager 申请执行任务的容器，再联系分配到的 NodeManager 启动任务。AM 收集进度，任务成功或用尽重试后结束，客户端据此拿到状态。一个应用可以有多次 AM 尝试，一个任务也可能因失败有多次执行尝试。

<!-- drill: yarn-start -->

## 资源账按节点算

队列眼下能用两台机器，各剩 6 GiB 和 2 vcores。假设 AM 已在别处运行，每个任务申请 4 GiB 和 1 vcore。一台只能放一个任务，两个节点各剩 2 GiB，无法再放第三个 4 GiB 的容器。把全局 12 GiB 除以 4 GiB 会高估可放数量。若容器按 1 GiB 整数分配，改成 3 GiB、1 vcore，且应用实际能够稳定运行，理论上可以同时放 4 个。

<!-- drill: yarn-binpack -->

资源申请还要满足队列配额、节点标签和调度粒度。集群空闲并不代表本队列或目标节点有可用资源。排队时间长时要查队列配置和调度诊断。容器启动了又被杀，则查容器日志、超限信息和实际内存峰值。

<!-- drill: yarn-queue -->

## 常见配置放在哪里

| 配置 | 常见所在文件 | 作用 |
| --- | --- | --- |
| `fs.defaultFS` | core-site.xml | 无前缀文件路径默认去哪套文件系统 |
| `mapreduce.framework.name` | mapred-site.xml | MapReduce 走 YARN 还是本地运行 |
| `mapreduce.map.memory.mb` | 作业或 MapReduce 配置 | Map 容器的内存申请量 |
| `mapreduce.map.java.opts` | 作业或 MapReduce 配置 | Map JVM 的启动参数 |
| `yarn.nodemanager.aux-services` | yarn-site.xml | 为 NodeManager 配置辅助服务，例如 MR Shuffle |

容器内存还要容纳 JVM 非堆内存、线程栈和可能的子进程。给 4 GiB 容器直接配置 4 GiB 堆，可能碰到容器内存上限。调内存时先确认诊断是 Java 堆耗尽、进程总内存超限，还是节点其他问题。还应确认读取的是提交端实际生效的配置。

<!-- drill: yarn-memory -->

## 用状态决定往哪看

用应用 ID 关联调度日志、ResourceManager UI 和 YARN 输出。应用长时间停在 ACCEPTED，要先确认 AM 有没有拿到启动机会。进入 RUNNING 后如果进度慢，再看 AM 申请容器和各个任务。终态检查时同时看最终结果和 Diagnostics。以下只读命令需要有权限的测试环境，取日志时还取决于集群日志聚合配置。

~~~bash
yarn application -status application_1700000000000_0012
yarn logs -applicationId application_1700000000000_0012
~~~

<!-- drill: yarn-trace -->

## 自己读一次资源记录

三台机器空闲量分别是 8 GiB/2 vcores、5 GiB/2 vcores 和 3 GiB/1 vcore，AM 另算。假设没有其他约束，一个任务要 4 GiB 与 1 vcore。写出三个节点各能放几个、总共几个。答案是 2、1、0，总共 3 个。再把每个任务改成 2 vcores，答案变成 1、1、0，总共 2 个。由此说出哪项资源卡住了每台机器。第一台改变后由 vcore 限制，第二台两种配置都不足以放两个任务，第三台内存始终不够。

## 从任务明细回到调度指标

如果应用需要启动 50 个同规格 Map，而额定资源最多给 5 个容器，需要分多轮运行。容器没有固定按等时轮次启动，前一任务一结束就可能腾出位置。要估算完成时间，先从任务明细看常见耗时和最慢任务，再看 AM 的容器请求数量、预约与实际分配。队列上限紧张时直接提高每个任务的内存申请，可能只能同时运行更少任务。申请内存与运行中使用的内存也要分别读。前者帮助调度放置，后者能解释程序为何被杀或留有余量。

例如同一节点有 24 GiB 和 8 vcores，每个任务申请 6 GiB、1 vcore，最多同时四个。保持内存申请不变，把 vcore 申请从 1 改成 2，计算结果仍是四个。内存仍允许四个，CPU 刚够四个。改成 3 vcores，最多只剩两个。

## 延伸阅读

- [Apache Hadoop YARN 架构](https://hadoop.apache.org/docs/stable/hadoop-yarn/hadoop-yarn-site/YARN.html)
- [Apache Hadoop YARN 命令手册](https://hadoop.apache.org/docs/stable/hadoop-yarn/hadoop-yarn-site/YarnCommands.html)
