import type { CourseLesson } from '../courseMap'

export const clusterLessons: CourseLesson[] = [
  {
    id: 'hadoop',
    unit: 'cluster',
    title: "Hadoop 入门：文件、资源和批量计算",
    objective: "从一份配送日报区分 HDFS、YARN 和 MapReduce，估算并行扫描耗时并定位异常阶段。",
    concepts: ["Hadoop Common", "HDFS", "YARN", "MapReduce", "数据本地性"],
    prerequisites: ["sql", "warehouse"],
    practice: [],
    check: {
      question: "输入 180 GiB，目标 20 分钟内扫描完。每台机器稳定读 64 MiB/s，按理想均匀读取至少要几台？",
      choices: ["1 台", "2 台", "3 台"],
      answer: 2,
      explanation: "180 GiB = 184,320 MiB。每台 1,200 秒最多读 76,800 MiB，两台只有 153,600 MiB，要三台才够。"
    },
    checks: [
      {
        question: "同一份输入在单机和集群总额分别为 900 与 840 分。打算把其中一套作为可发布结果，应先做什么？",
        choices: ["对齐输入批次并按站点比对", "以集群结果代替并行前结果", "只用耗时更短的一次结果"],
        answer: 0,
        explanation: "运行模式不同不决定口径准确性。先固定输入清单、参数与有效记录规则，再逐站找到 60 分的差异。"
      },
      {
        question: "两次计算分别扫描 100 GiB，第二次扫描更快但排队更久。要判断并行改动是否改善计算过程，优先看什么？",
        choices: ["只看调度触发到结果产出的时间", "固定输入后比较阶段耗时与任务吞吐", "只看任务有多少个容器"],
        answer: 1,
        explanation: "执行阶段指标回答计算是否变快。调度到发布总时长反映业务等待，容器数量需要结合实际工作判断。"
      }
    ],
    interview: [
      {
        question: "Hadoop 的三层分别做什么？追问：任务起不来但 HDFS 能读，怎么给值班同事分派排查？",
        answer: "HDFS 保存输入和产物，YARN 划资源，MapReduce 执行并行处理。先从应用 ID 查 YARN 队列、AM 是否启动以及 Diagnostics。若应用已启动且任务读失败，再按具体路径回查 HDFS。"
      },
      {
        question: "什么叫数据本地性？追问：所有输入都平均分给节点，就一定能按机器数线性提速吗？",
        answer: "数据本地性是优先让任务靠近输入副本，减少原始数据跨网络读取。扫描可并行，启动、网络 Shuffle、输出提交和慢任务仍会影响总耗时。我会分别比较各阶段指标。"
      },
      {
        question: "批处理为什么常按日期读取分区？追问：午夜跑出的任务应按什么日期对账？",
        answer: "按业务日期可以限定输入范围和补数范围。午夜开始的任务可能在处理前一天。对账用提交的业务日期、固定输入清单和目标分区，记录运行日期用于追踪调度。"
      }
    ]
  },
  {
    id: 'hdfs',
    unit: 'cluster',
    title: "HDFS：文件如何跨机器保存和读取",
    objective: "按块大小和副本数计算物理占用，画出读写路径并判断小文件和机架故障的影响。",
    concepts: ["NameNode", "DataNode", "数据块", "副本", "写入管道", "输入切片"],
    prerequisites: ["hadoop"],
    practice: [],
    check: {
      question: "两个 60 MiB 文件和一个 260 MiB 文件，块大小 128 MiB，副本因子 3。逻辑块和块副本分别是多少？",
      choices: ["5 块，15 份", "4 块，12 份", "5 块，18 份"],
      answer: 0,
      explanation: "两个小文件各占一块。260 MiB 占三块，所以共五块，复制因子 3 得 15 份。"
    },
    checks: [
      {
        question: "一台 DataNode 同时是很多文件的副本位置。它重启后 NameNode 该从什么信息知道它还有哪些块？",
        choices: ["读取客户端的输入切片计划", "只依据该 DataNode 的心跳时间", "对照该 DataNode 上报的块清单"],
        answer: 2,
        explanation: "心跳告诉 NameNode 节点在运行。块上报说明节点当前保存哪些块。切片属于计算读取。"
      },
      {
        question: "有 64 个 4 MiB 文件。保留原样与合并成 2 个 128 MiB 文件，复制因子均为 2。哪个实际差异合理？",
        choices: ["合并后约少复制 256 MiB 数据", "合并减少文件与块元数据，数据副本字节近似不变", "两个方案的逻辑块数都为 64"],
        answer: 1,
        explanation: "原布局有 64 个逻辑块，合并后有 2 个，两边的文件字节均为 256 MiB，复制后约占 512 MiB。"
      }
    ],
    interview: [
      {
        question: "怎么向新人解释 HDFS 写入的三副本？追问：客户端要把字节独立发三遍吗？",
        answer: "客户端向 NameNode 申请块位置，然后把数据包发给管道的第一个 DataNode。节点把包向后转发，确认沿管道返回。管道故障时要根据配置和故障位置恢复，并查实际副本数。"
      },
      {
        question: "副本是否等于备份？追问：三副本文件被误删，检查恢复时优先找什么？",
        answer: "副本主要提高同一份当前数据的可用性，删除操作发生在同一命名空间。先查回收站策略、已有快照和独立备份，再核对可恢复版本。"
      },
      {
        question: "为什么不能只用 HDFS 块数预测 Map 数？追问：切片经过一行中间怎么办？",
        answer: "块是存储范围，切片是 InputFormat 为计算定义的逻辑范围。普通文本的 RecordReader 处理记录边界，实际 Map 数查看生成的切片或任务列表。"
      }
    ]
  },
  {
    id: 'hdfs-recovery',
    unit: 'cluster',
    title: "HDFS 恢复：安全模式、检查点与主备切换",
    objective: "区分镜像和日志、检查点和 HA，用安全模式和副本状态判断恢复动作。",
    concepts: ["FsImage", "Edits", "checkpoint", "安全模式", "Standby", "JournalNode", "ZKFC"],
    prerequisites: ["hdfs"],
    practice: [],
    check: {
      question: "两台 NameNode 均能看到 5 个 JournalNode。主切换时只有 2 个 JournalNode 能持久写入。还能提交编辑日志吗？",
      choices: ["能，两台 NameNode 也可参与表决", "不能，共享日志需要至少 3 个 JournalNode", "能，只要 Standby 已读完之前的日志"],
      answer: 1,
      explanation: "QJM 多数来自配置的 JournalNode，五节点多数为三。两台 NameNode 不补 JournalNode 的票。"
    },
    checks: [
      {
        question: "启动时比例条件已满足，客户端仍报 Safe mode is ON。先确定哪项？",
        choices: ["把每个文件的复制因子降到 1", "把写失败先视为磁盘全部损坏", "确认实际安全模式与延时或其他退出条件"],
        answer: 2,
        explanation: "安全块比例是进入或退出判断的一部分，还可能存在等待时间、最少节点要求或手动模式。"
      },
      {
        question: "fsck 显示订单分区一块缺失，另有普通块副本不足，但目录清单能列出。优先结论是什么？",
        choices: ["列出目录只证明元数据可见，要查缺块的恢复来源", "目录能列出说明所有块都能从 Standby 读回", "立即增加副本数即可重建缺失的数据块"],
        answer: 0,
        explanation: "NameNode 可以列出命名空间记录。缺块要追回最后有效副本或用备份恢复，仍有副本的块可另行补足。"
      }
    ],
    interview: [
      {
        question: "什么情况下 checkpoint 能缩短重启？追问：它同时解决 NameNode 单点故障吗？",
        answer: "把已处理的编辑日志合入较新的 FsImage，下次只需回放较短的增量。它一般不会提供自动接替服务，要配 HA 才有 Active 与 Standby 切换能力。"
      },
      {
        question: "安全模式期间 HDFS 发生了什么？追问：看到一半 DataNode 未上报就强退会怎样？",
        answer: "NameNode 正在积累已上报安全块的证据，通常禁止修改并暂停块复制。节点状态尚不明时强退可能在缺少足够副本信息的状态下开放写入，我会先查节点和缺块明细。"
      },
      {
        question: "QJM 和 ZooKeeper 在自动故障转移中怎么分工？追问：旧 Active 没停机怎么办？",
        answer: "JournalNode 为编辑日志提供多数持久写入，ZKFC 借 ZooKeeper 协调 Active 选择。还要让旧服务无法继续影响共享状态，验证旧写入被隔离和客户端走逻辑 nameservice。"
      }
    ]
  },
  {
    id: 'yarn',
    unit: 'cluster',
    title: "YARN：应用启动与容器资源排队",
    objective: "追踪客户端、RM、AM 和 NM 的提交链路，从应用状态与资源申请定位排队或失败。",
    concepts: ["ResourceManager", "NodeManager", "ApplicationMaster", "Container", "队列", "容器内存"],
    prerequisites: ["hadoop", "hdfs"],
    practice: [],
    check: {
      question: "两个节点各有 8 GiB 与 1 vcore 空闲，任务需要 3 GiB 与 1 vcore，AM 已运行。无其他限制时最多并行多少个？",
      choices: ["4 个", "5 个", "2 个"],
      answer: 2,
      explanation: "每台的 CPU 资源只有 1 vcore，虽然内存能放两个，仍至多安排一个。"
    },
    checks: [
      {
        question: "应用排队 3 分钟后 AM 正常运行，任务没有启动。要区分 AM 未申请与请求未获批，优先看什么？",
        choices: ["只看 NameNode 上数据总容量", "对比 AM 的任务容器请求和调度分配", "只看队列里已完成的应用数"],
        answer: 1,
        explanation: "运行中的 AM 可以继续提出任务容器请求。把请求的数量、规格、节点约束与实际分配对应起来。"
      },
      {
        question: "把 Map 容器从 4 GiB 加到 6 GiB 后，任务更慢。节点每台仅可分配 12 GiB，原本 3 个任务并行，vcore 足够。第一项解释是什么？",
        choices: ["每台最多从 3 个降到 2 个", "每台至多并行数仍固定为 3", "Map 任务总量会自动变成原来三分之二"],
        answer: 0,
        explanation: "原来 12 ÷ 4 = 3，调到 6 后 12 ÷ 6 = 2。输入切片决定总任务数，但容器规格影响一次能跑几个。"
      }
    ],
    interview: [
      {
        question: "MapReduce 作业提交后谁启动任务？追问：RM 重启时 AM 和 NM 的职责是否变了？",
        answer: "客户端提交应用，RM 调度启动 AM 的首容器，AM 再申请任务容器并联系 NM 启动。RM 重启可能触发恢复流程，但这三个角色的职责边界相同，具体恢复看部署和应用尝试状态。"
      },
      {
        question: "YARN 显示有空闲内存，为什么还排队？追问：相差 1 GiB 的碎片怎么验证？",
        answer: "查目标队列的配额与 AM 限制、容器的整组资源申请、可用节点标签和两项资源的分布。若两个节点各空 3 GiB，也无法通过合并满足一个 4 GiB 任务。"
      },
      {
        question: "怎么区分 Java OOM 与容器被超限杀掉？追问：能不能直接同时调大两项内存配置？",
        answer: "先看失败尝试与容器诊断，区分 JVM 抛出的内存错误和 NodeManager 的限制。再看堆、非堆与子进程峰值，按瓶颈调整并重新衡量队列吞吐和成本。"
      }
    ]
  },
  {
    id: 'mapreduce',
    unit: 'cluster',
    title: "MapReduce：从输入记录到分组结果",
    objective: "手写 Mapper 和 Reducer 的键值对，识别无 Reduce 的适用场景与重复副作用。",
    concepts: ["InputFormat", "RecordReader", "Mapper", "Reducer", "OutputCommitter"],
    prerequisites: ["yarn", "hdfs", "grain"],
    practice: [],
    check: {
      question: "先统计门店 6 的费用合计 200 分、门店 8 为 350 分。两个门店都归北区。下一阶段想输出北区金额，需要什么映射？",
      choices: ["继续按门店编号汇总", "将两个局部结果写成 (北,200)、(北,350)", "每条结果写成 (北,1) 再求和"],
      answer: 1,
      explanation: "目标粒度改成区域，用区域为键、门店金额为值，就能加出 550 分。输出 1 统计的是门店数。"
    },
    checks: [
      {
        question: "普通按站点汇总的 Map 输入是 8 个切片，配置 3 个 Reducer。这些数字怎样理解？",
        choices: ["8 个逻辑 Map 任务，3 个逻辑 Reduce 任务", "3 个 Map 任务，8 个 Reduce 任务", "11 个 Map 任务，Reduce 由副本数决定"],
        answer: 0,
        explanation: "每切片对应一个逻辑 Map。Reducer 数按作业配置选择。失败重试会增加尝试次数，无须增加逻辑任务数。"
      },
      {
        question: "同一运单在两个切片分别有 08:00 和 08:30 两个状态。该如何确保所有运单各保留全局最新记录？",
        choices: ["每个切片内部留最后一行，直接追加结果", "把所有行按站点分组，只选每站最后一行", "按运单号会合，再比较时间和同时间的版本号"],
        answer: 2,
        explanation: "同一运单要跨切片会合。按该业务键聚组，比较时间和版本才能稳定选择唯一一行。"
      }
    ],
    interview: [
      {
        question: "怎样用 MapReduce 做门店成交额？追问：如何验收有错误行的输入？",
        answer: "Map 先解析并筛掉无效记录，以门店为键、金额分为值。Reduce 按门店累加。我会记录坏行数量和样例，核对有效输入金额与各店输出总额。"
      },
      {
        question: "什么时候可以不设 Reducer？追问：做全局去重仍能这么做吗？",
        answer: "逐行转换、字段清洗、过滤等每行独立的任务可以 zero reducer。同一键可能跨切片时，去重需要安排跨输入会合，或者能够证明上游已做互斥分组。"
      },
      {
        question: "任务尝试失败后重跑，为什么要关注外部写入？追问：用什么键避免追加两次？",
        answer: "框架能管理接入提交协议的常规文件输出。自行写外部系统需要业务幂等。可使用业务日期加稳定订单号做唯一键或覆盖明确输出版本。"
      }
    ]
  },
  {
    id: 'shuffle',
    unit: 'cluster',
    title: "Shuffle：分区、排序、溢写与热点",
    objective: "画出 Map 输出从缓冲区到 Reducer 的路径，设计可重复合并的聚合并定位热键。",
    concepts: ["Partitioner", "Spill", "Merge", "Combiner", "Shuffle Bytes", "数据倾斜"],
    prerequisites: ["mapreduce"],
    practice: [],
    check: {
      question: "同一站点在四个 Map 各自产生 20 条计数记录。若每个 Map 都对这一键执行求和 Combiner，理论上 Reducer 收到多少条该键的局部值？",
      choices: ["1 条", "20 条", "4 条"],
      answer: 2,
      explanation: "每个 Map 把自己的 20 条合为 1 条。四个 Map 是四份独立局部值，Reducer 再合为全局结果。"
    },
    checks: [
      {
        question: "作业显示 spill 多，调大 Map 缓冲后 JVM OOM 增多。下一步选哪条？",
        choices: ["继续增大缓冲直到只剩一次 spill", "找出峰值来源，权衡任务内存与输出量再试", "把溢写触发比例设到超出缓冲容量"],
        answer: 1,
        explanation: "更大的缓冲占用 JVM 资源。先看输出列与过滤的优化空间，再在适当的容器内存下测试时间和峰值。"
      },
      {
        question: "A 有用户 3、5、7，B 有 5、7、9。希望先局部精确去重再全局加总不同用户数，哪种中间值可直接支持正确合并？",
        choices: ["发送去重集合并做并集，最后计数", "发送每份文件的不同用户数并加总", "发送每份文件的最大用户号并取最大"],
        answer: 0,
        explanation: "集合并集是 {3,5,7,9}，得 4。把 3 加 3 会把用户 5 和 7 重复计算。集合准确但可能占用较多资源。"
      }
    ],
    interview: [
      {
        question: "Map 输出到 Reduce 的步骤是什么？追问：溢写文件放在哪？",
        answer: "先分区，记录进入 Map 的内存缓冲，达到阈值排序并溢写本地磁盘，再归并中间文件。Reducer 拉取属于自己的一段，归并和分组后执行计算。"
      },
      {
        question: "Combiner 为什么不能直接平均？追问：可以利用它做全局平均吗？",
        answer: "各 Map 的行数可能不一样，局部平均等权相加会改口径。中间值改成总和与条数的有序对，两项都相加，最后一起相除。"
      },
      {
        question: "增加 Reducer 为什么可能没解掉倾斜？追问：准备怎么证明是热键？",
        answer: "同一键通常仍由同一 Reduce 分区处理。先比每个任务的数据量，再统计最高频的键。确认是可拆分的聚合后试两阶段加盐，也要检验输出一致。"
      }
    ]
  },
  {
    id: 'files',
    unit: 'cluster',
    title: "大数据文件格式：列式布局与压缩",
    objective: "判断分区、列裁剪和统计过滤分别能省哪些读取，并验证格式改写的兼容性。",
    concepts: ["Parquet", "ORC", "Row Group", "Stripe", "字典编码", "谓词下推"],
    prerequisites: ["hdfs", "mapreduce"],
    practice: [],
    check: {
      question: "4 个 ORC stripe 的金额列各 4 MiB、订单列各 10 MiB。条件只可能命中其中 2 个 stripe，查询订单号和金额，估算相关列读取量为多少？",
      choices: ["8 MiB", "28 MiB", "56 MiB"],
      answer: 1,
      explanation: "两个候选 stripe 每组读 14 MiB，合计 28 MiB。8 MiB 漏了订单号列，56 MiB 是四组都读。"
    },
    checks: [
      {
        question: "用户要求留存订单号 0015，并以 0.01 元为计量核对价格。迁移字段类型应先选哪种？",
        choices: ["订单号字符串，价格用分或合适 DECIMAL", "订单号长整数，价格用浮点", "订单号字符串，价格用布尔标识"],
        answer: 0,
        explanation: "字符串保留前导零。分整数或合适的 DECIMAL 精度能满足精确金额对账。"
      },
      {
        question: "只改为列式存储，原查询仍 SELECT *，涉及两天的 24 个分区，统计过滤也未生效。还没有哪项证据？",
        choices: ["可依据实际文件比较存储大小", "可观察每列编码与压缩方式", "证明只读所需业务列和日期分区"],
        answer: 2,
        explanation: "SELECT * 通常仍需要所有输出列。列式格式可以改善编码和压缩，但要结合实际分区谓词以及投影读法确认读取优化。"
      }
    ],
    interview: [
      {
        question: "ORC 或 Parquet 为什么适合报表查询？追问：SELECT * 仍一定会读少很多吗？",
        answer: "同组的同一列集中，可以只读需要的列，也能依靠统计跳过部分组。SELECT * 通常需要所有列，读取收益取决于压缩、编码、分区和实际谓词过滤情况。"
      },
      {
        question: "谓词下推与目录分区有什么区别？追问：有了日期分区以后为什么还要看文件内部布局？",
        answer: "分区过滤在文件清单层排除无关目录。谓词下推由格式读取器在打开候选文件后利用列统计进一步裁剪。某天内部数据多时仍有显著差别。"
      },
      {
        question: "压缩后的文件怎么判断能否并行读？追问：一个 gzip 文件占多个 HDFS 块能切吗？",
        answer: "看格式边界和读取器。普通单流 gzip 文本通常不能从任意块偏移解码。列式格式内的独立区域可用合适的读取器分段读取。"
      }
    ]
  },
  {
    id: 'hive',
    unit: 'cluster',
    title: "Hive：Metastore、日期分区和分桶",
    objective: "创建并读懂 Hive 外部表、分区和桶声明，验证实际文件位置、查询日期与聚合结果。",
    concepts: ["HiveQL", "Metastore", "外部表", "托管表", "分区裁剪", "Bucket"],
    prerequisites: ["warehouse", "files"],
    practice: [],
    check: {
      question: "两天的 ORC 目录各有 3 GiB。只登记第 1 日分区，SELECT 按两天汇总。Hive 计划能看见什么？",
      choices: ["两天合计 6 GiB，因为可自动按 dt 目录发现", "已登记的第 1 日，约 3 GiB", "空目录，因分区数必须至少为 2"],
      answer: 1,
      explanation: "普通分区表按登记的元数据选择分区。第 2 日需先由对应同步机制注册，或显式登记并核对位置。"
    },
    checks: [
      {
        question: "请求运营回查一个日期的全部门店，数据一个月 6,000 万行，门店 20 万个。目录分区的第一选择是什么？",
        choices: ["按业务日期分区，检查文件大小和扫描计划", "按门店号分区，依靠日期字段行过滤", "按运单号分区，追踪每行的文件路径"],
        answer: 0,
        explanation: "最常见的筛选单位是日期。高基数门店和运单直接做目录分区，可能产生大量稀疏分区和文件。"
      },
      {
        question: "只修改 DDL 声明把表改成按 depot_id 分 16 个桶，旧文件仍是原来的布局。上线前要验证什么？",
        choices: ["只查 Metastore 是否显示 16", "只看日期目录是否还在", "实际写入布局是否满足桶规则，计划能否利用"],
        answer: 2,
        explanation: "记录声明和文件布局可能不一致。先通过适当方式重写并核对桶，再确认计划与金额结果。"
      }
    ],
    interview: [
      {
        question: "外部表和托管表的主要差别？追问：外部表删表为什么也要先看配置？",
        answer: "托管表的数据生命周期由 Hive 管理。外部表通常由外部流程维护文件，但某些版本和属性会让删表同步清理路径，所以先确认实际表类型、属性和存储位置。"
      },
      {
        question: "Hive 分区和分桶按什么组织？追问：按日期分区、按门店分 8 桶如何理解？",
        answer: "每个日期有自己的逻辑分区，常对应一个目录。每个该日期的分区再依据门店键哈希放到 8 个逻辑桶。读取加速要看写入布局和计划是否满足条件。"
      },
      {
        question: "HDFS 有文件，Hive 为何查不见？追问：SHOW PARTITIONS 已有这天时，再查谁？",
        answer: "先看库表名称、业务日和分区是否登记。已存在的话，读该分区的 LOCATION，核对目录、权限、文件格式和 parser 能否按表结构读取。"
      }
    ]
  },
  {
    id: 'hive-joins',
    unit: 'cluster',
    title: "Hive 关联：保持结果粒度与处理热键",
    objective: "核对关联前后的金额和业务键，选择 Shuffle、广播或热键拆分并验证语义。",
    concepts: ["LEFT JOIN", "LEFT SEMI JOIN", "Map Join", "维表唯一键", "热键加盐"],
    prerequisites: ["hive", "grain", "shuffle"],
    practice: [],
    check: {
      question: "事实表两单 120、150 分，各匹配同一个有两个版本的站点。另有无匹配一单 200 分。直接 LEFT JOIN 的行数和金额是多少？",
      choices: ["3 行，470 分", "4 行，540 分", "5 行，740 分"],
      answer: 2,
      explanation: "两单各有两条匹配，共四行 540 分。LEFT JOIN 同时保留未匹配的一行 200 分，总共五行 740 分。"
    },
    checks: [
      {
        question: "想删除当前地域字典中没有出现的站点运单，同时只输出运单号和费用。字典可能重复。哪个策略匹配需求？",
        choices: ["保留事实全量的 LEFT JOIN", "用存在性关联，只保留匹配过的事实行", "用字典覆盖事实表原来的站点键"],
        answer: 1,
        explanation: "存在性判断按左表粒度保留符合条件的行。即使字典有重复，金额也不会被右表匹配次数放大。"
      },
      {
        question: "站点维表有两个历史版本，用户问的是运单发生时所属区域。哪种删除重复的方式正确？",
        choices: ["依据事件时刻匹配维表有效期", "按名称字典序只取第一条", "只用查询当天最新的站点归属"],
        answer: 0,
        explanation: "应按运单发生时间和维表生效期匹配，保证每单匹配唯一的当时有效版本。"
      }
    ],
    interview: [
      {
        question: "LEFT JOIN 的右表日期条件放在哪里？追问：左表日期也能放在 ON 吗？",
        answer: "要保留未匹配订单时，右表日期放到 ON 或预筛的右表里。左表日期通常在 WHERE 或前置子查询限制，只写在 ON 可能让其他日期的左表行继续以未匹配形式保留。"
      },
      {
        question: "什么时候选择广播关联？追问：小表 10 MiB 能直接判断吗？",
        answer: "过滤投影后足够小且内存留有空间时，广播可以减少大表 Shuffle。只是压缩文件大小不能代表哈希结构内存，需核对构表峰值、支持的连接类型和执行计划。"
      },
      {
        question: "同一热键让一个任务包揽半场，怎么拆？追问：维表也有重复怎么办？",
        answer: "确认结果粒度后，热键事实行用稳定字段分盐，右表按盐复制有限的匹配行。维表若本应唯一则先修重复；若一对多是业务要求，要验算输出行数和扩张成本。"
      }
    ]
  },
  {
    id: 'hive-tuning',
    unit: 'cluster',
    title: "Hive 调优：定位扫描、倾斜与小文件瓶颈",
    objective: "从计划和执行指标选择调优动作，在固定输入上比较结果一致性、执行时间和资源。",
    concepts: ["EXPLAIN", "列投影", "统计信息", "CBO", "慢任务", "执行基线"],
    prerequisites: ["hive-joins", "files"],
    practice: [],
    check: {
      question: "旧版在昨天扫描 80 GiB、执行 10 分钟。新版扫描 8 GiB、执行 4 分钟。新版的平均金额少 2 分，先看什么？",
      choices: ["把新版上线，少 2 分通常正常", "按键对齐输入和产出，查过滤及关联口径", "只增加重复测量次数，忽略输出差异"],
      answer: 1,
      explanation: "调优必须在同口径上比较。先确定是不是丢了低频分区、过滤了空值或改变了关联粒度。"
    },
    checks: [
      {
        question: "旧计划统计认为昨天大表 2 万行，实测 300 万行。相关任务平均 I/O 小但构表被杀。监控哪项最有用？",
        choices: ["输出文件的列表显示顺序", "调度系统近七日创建的任务数", "构表内存峰值与计划中估计行数的偏差"],
        answer: 2,
        explanation: "构表实际输入是估计的 150 倍。确认执行计划和哈希内存峰值能解释为何选择不合适的广播。"
      },
      {
        question: "同一批输入重复三次中，处理耗时稳定 2 分钟，但排队 2、8、12 分钟。问题最可能在哪层？",
        choices: ["调度时段与队列资源", "文件行组统计是否最优", "门店键的哈希是否均匀"],
        answer: 0,
        explanation: "从提交到结束的变化来自排队。先比各时段队列可用资源，再决定能否改变资源申请策略。"
      }
    ],
    interview: [
      {
        question: "Hive 查询慢，第一分钟怎么问？追问：看到扫描很多文件要如何证明是小文件瓶颈？",
        answer: "先区分等待与执行，再从计划确认分区、列和 Join。看文件大小分布、任务启动耗时和扫描吞吐。重写同样业务数据后，固定输入和缓存条件比较执行阶段。"
      },
      {
        question: "统计数据过时会影响什么？追问：收集统计后怎么验收？",
        answer: "统计误差会影响代价估算，可能选错连接顺序、广播侧或阶段设计。更新后核对计划、样本真实行数和内存，并在固定数据上比较输出与阶段指标。"
      },
      {
        question: "怎样报告优化效果？追问：执行快一半但总时间一样算有效吗？",
        answer: "报告排队时间、执行时间、扫描和 Shuffle 字节、资源量与业务校验。若排队抵消了执行收益，我会按执行与端到端分别给出数据，说明用户等待没有改善。"
      }
    ]
  },
  {
    id: 'zookeeper',
    unit: 'cluster',
    title: "ZooKeeper：服务会话、选主和多数派",
    objective: "根据会话事件推导临时节点状态，计算多数派，说明如何保护接手后的业务写入。",
    concepts: ["znode", "session", "临时节点", "顺序节点", "watch", "多数派", "隔离令牌"],
    prerequisites: ["hdfs-recovery"],
    practice: [],
    check: {
      question: "4 个普通等权投票节点被网络切成 2 和 2。哪侧可组成服务提交写入所需的多数？",
      choices: ["两侧都不行", "两侧都可以", "先收到客户端连接的一侧可以"],
      answer: 0,
      explanation: "四个投票节点需要三票。两侧各两票，均无法形成多数。"
    },
    checks: [
      {
        question: "旧 Worker 会话已过期，它曾创建临时顺序节点 0007。重连后还要继续参与任务选举，怎么做？",
        choices: ["继续拿 0007 写入业务存储", "建立新会话并重新注册竞争，读取当前资格", "只设置新的 watch，沿用旧临时节点"],
        answer: 1,
        explanation: "会话过期后旧临时节点被删除。新会话要重新注册并读取当前顺序与任期，不能继承旧资格。"
      },
      {
        question: "有两个发布者同时尝试更新配置，均读到 znode 版本 8，想避免后写者盖掉已经变化的状态。怎么提交？",
        choices: ["按客户端时钟大小决定谁先写", "都不指定预期版本，事后再查日志", "用版本 8 作条件写，冲突方重读协商"],
        answer: 2,
        explanation: "指定预期版本实现带条件的更新。首先成功的更新推进版本，后续仍持版本 8 的写入应失败并重读。"
      }
    ],
    interview: [
      {
        question: "ZooKeeper 临时节点何时删除？追问：断线提示能否视为锁已释放？",
        answer: "临时节点随服务端会话过期或关闭而消失，也可显式删除。TCP 短断时可能还保持有效会话。锁持有方要按断线策略停止敏感写入，恢复时确认资格。"
      },
      {
        question: "普通 watch 可以当变更日志吗？追问：收到通知时如何拿到最终状态？",
        answer: "普通 watch 是一次性通知。可以在收到通知后重读当前值并登记下一次 watch，不保证读到每个中间版本。如果要追溯每次发布，需要独立持久记录。"
      },
      {
        question: "怎么用临时顺序节点选主？追问：旧主会话过期仍能更新外部数据如何处理？",
        answer: "候选创建临时顺序节点，较小序号先取得资格，等待者观察前一个。下游需要验证当前有效且单调推进的写入资格，与更新同一事务或等效处理，以阻止旧主继续写。"
      }
    ]
  },
  {
    id: 'batch-incident',
    unit: 'cluster',
    title: "批处理排障：定位缺数并安全补跑",
    objective: "沿输入、元数据、应用和发布链路定位缺数，制定可重放的补跑范围与验收清单。",
    concepts: ["批次清单", "应用诊断", "输出校验", "幂等重跑", "日期分区", "产物发布"],
    prerequisites: ["yarn", "hive-tuning", "zookeeper"],
    practice: [],
    check: {
      question: "前一天日报为 800 分，重算覆盖目标日期的完整结果为 950 分，重复提交同一版本两次。正确处理后的目标分区金额应为多少？",
      choices: ["1,750 分", "950 分", "1,900 分"],
      answer: 1,
      explanation: "发布的是该日期的完整版本。重复提交应仍为 950 分。1,750 是误将旧版和新版相加，1,900 是把新版叠了两次。"
    },
    checks: [
      {
        question: "上游一条记录 60 分被重传两次，确认业务事件号和版本完全相同。其余业务结果金额 1,000 分。应核对到多少？",
        choices: ["1,000 分，滤掉该事件全部三行", "1,180 分，合计三份 60", "1,060 分，按稳定事件号与版本留一份"],
        answer: 2,
        explanation: "重传两次加原记录是三份相同行。去重应该保留业务上的一笔 60 分，汇总为 1,060 分。"
      },
      {
        question: "业务说第 6 日只有 95 笔，但你查第 6 日落盘产物和校验都有 100 笔。排查哪条最贴近？",
        choices: ["确认上下游日期参数、产物版本和消费端筛选", "减少 HDFS 的集群容量来重放当前批次", "只用第 5 日的成功运行证明第 6 日没问题"],
        answer: 0,
        explanation: "落盘与消费显示不同，核对消费者读的是同日同版本，再查额外筛选和缓存。"
      }
    ],
    interview: [
      {
        question: "成功的任务为什么能输出缺数？追问：如果上游四批只到了三批怎么恢复？",
        answer: "进程成功不能保证输入齐全。对照预期清单找到迟到批次，确认日期和版本，补齐后重算目标分区。发布前核对业务键、金额和样本站点。"
      },
      {
        question: "已经有旧版本的日报，怎么补数防重复？追问：两台调度器同时提交补跑怎么办？",
        answer: "固定输入快照，产生新版本并验证，再原子发布到该业务日期。调度或提交层约束同一日期的写入资格，避免并发覆盖。重复输入仍应产生相同结果。"
      },
      {
        question: "如何证明这次事故已经关闭？追问：BI 还显示旧值算不算恢复完成？",
        answer: "计算产物需要按完整性、业务口径和影响日期验收。还要用消费端读取的实际版本和抽样指标确认它读到修正结果。BI 若仍显示旧值，继续查数据源和刷新链路。"
      }
    ]
  }
]
