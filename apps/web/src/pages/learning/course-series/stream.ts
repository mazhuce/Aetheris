import type { CourseLesson } from '../courseMap'

export const streamLessons: CourseLesson[] = [
  {
    id: "spark-start", unit: "spark",
    title: "Spark 入门与集群分工",
    objective: "用一张门店日报说明 Spark 怎样拆分数据、执行计算并交付结果。",
    concepts: ["Driver","Executor","集群管理器","RDD","DataFrame","Action"],
    prerequisites: ["sql","warehouse"],
    practice: [],
    check: { question: "日销售表分四份待处理。每份都可独立筛付费订单，哪种过程能正确得到门店日报？", choices: ["各自筛选后，把相同门店的有效金额合并","每份找销售最高的一家，只合并第一名","按文件合计后直接输出四家门店"], answer: 0, explanation: "每份先筛有效订单，再按门店跨分区合计。门店可能出现在多个文件中。" },
    checks: [
      { question: "需要比较两天 12 亿行明细，怎样尽量控制 Driver 的内存使用？", choices: ["把明细全部 collect 后分两天求和","用分布式计算先分别合并成日总额，只取两行结果","在 Driver 逐条缓存订单，再把缓存分给 Executor"], answer: 1, explanation: "把明细留在执行端聚合，再取规模已知的少量结果。" },
      { question: "四份订单切片，只有两个可用任务槽位。怎样向业务解释调度次序？", choices: ["Spark 必须把四份物理合并为两份","每个槽位能固定同时处理两个分区","可以先执行两项任务，槽位释放后接着执行其余任务"], answer: 2, explanation: "分区是任务处理的数据份额，任务槽位约束同时执行数量。" }
    ],
    interview: [
      { question: "Driver 和 Executor 各负责什么？追问：Notebook 模式和集群部署的 Driver 一定在同一位置吗？", answer: "我用订单日报说明。Driver 建计划和调度，Executor 分别扫描和聚合订单。Driver 在哪里取决于部署模式，实际要看提交配置与日志。" },
      { question: "RDD、DataFrame 和 SQL 怎么选？追问：DataFrame 能做哪些事让 SQL 更好执行？", answer: "订单明细是结构化表，我会用 SQL 或 DataFrame。列名和类型给优化器提供信息，例如把只读列和业务日期条件推向扫描。RDD 便于理解和自定义底层分区操作。" },
      { question: "Spark 为什么使用惰性计算？追问：定义了清洗又没落表，怎样确认是否执行？", answer: "先积累转换，再在请求结果时执行，这让 Spark 可以整体安排计算。我会看是否执行了 count、写文件之类的 Action，并在 UI 中确认。" }
    ]
  },
  {
    id: "spark-plan", unit: "spark",
    title: "Spark DAG、Stage 与任务边界",
    objective: "能从执行计划定位数据交换，读懂 Job、Stage 与 Task 的关系。",
    concepts: ["DAG","窄依赖","宽依赖","Shuffle","Exchange","Spark UI"],
    prerequisites: ["spark-start","shuffle"],
    practice: [],
    check: { question: "按店聚合的 Stage 中已经有 2 个目标分区。现在只保留金额超过阈值的门店，筛选本身需要什么？", choices: ["再增加一个按金额 Shuffle","可接在现有分区上检查每家店的结果","为每家达标门店各安排一个新的阶段"], answer: 1, explanation: "逐行筛选能用各分区已有的聚合结果，无需再次重分布。" },
    checks: [
      { question: "一次写表中显示两个 Job 和多个 Stage。怎样确定两侧关联在按门店搬运数据？", choices: ["发现两个 Job 就能确定是门店 Shuffle","看写表阶段是否一共只有两个 Task","在执行计划查门店键的 Exchange，交叉检查 Stage 读写指标"], answer: 2, explanation: "要看到交换键、节点类型及对应指标，Job 数量给不了这个证据。" },
      { question: "同一份已清洗的大明细用于两份报表。缓存改动值不值得，最直接的验证是什么？", choices: ["同一输入对比两份写出过程的重复扫描与总耗时","只看缓存对象是否已注册","把两份结果都缓存再比较结果大小"], answer: 0, explanation: "用实际扫描和耗时量化复用收益，同时确认内容和内存开销。" }
    ],
    interview: [
      { question: "Job、Stage、Task 如何对应？追问：一个保存语句一定只有一个 Job 吗？", answer: "保存请求计算。Shuffle 边界可划分 Stage，Stage 中按分区调度 Task。SQL 中广播等准备内容可产生额外 Job，具体看实际执行。" },
      { question: "宽窄依赖有什么运维意义？追问：为什么过滤能和扫描放在一起？", answer: "过滤一条记录只需它所在分区的字段，可和扫描流水执行。按门店聚合可能要把同一门店从多个分区集中起来，因此需交换。" },
      { question: "看到 Exchange 就说查询慢，哪里缺证据？追问：如何找真正最长的环节？", answer: "Exchange 表明有分布变化。我会查看阶段耗时、读写字节、任务长尾以及广播耗时，再确定优化扫描、交换还是落盘。" }
    ]
  },
  {
    id: "spark-join", unit: "spark",
    title: "Spark 多表关联与执行策略",
    objective: "能先验证关联粒度，再通过计划和资源成本比较广播与排序合并。",
    concepts: ["BroadcastHashJoin","SortMergeJoin","构建侧","关联放大","统计信息"],
    prerequisites: ["grain","spark-plan"],
    practice: [],
    check: { question: "左连接后有 5 个新门店的区域是 NULL。要保留原有订单合计并单列这些门店，怎样处理？", choices: ["在 WHERE 中只保留区域有值的记录","对维表增加占位行并与所有订单连接","把匹配不到的区域标成待归类，单独补查维表"], answer: 2, explanation: "左连接保住订单，缺资料另列，有利于核对总额和补全维表。" },
    checks: [
      { question: "维表磁盘压缩后 12 MB，参与广播时构建数据可能超过 200 MB。优化前看哪组证据？", choices: ["构建侧实际大小、并发广播与 Executor 内存","只对比原始文件和压缩文件的个数","只把自动广播阈值设得比 12 MB 多一点"], answer: 0, explanation: "广播复制及哈希结构的开销应按实际构建成本和进程资源评估。" },
      { question: "一店对应境内、境外两个真实渠道标签，需求改成按订单渠道归一个类别。应该改什么？", choices: ["把维表的两条记录任选一条保留","在事实表和维表用门店与渠道作为匹配条件并核验唯一性","对关联出的订单金额求 DISTINCT 后聚合"], answer: 1, explanation: "业务键应该体现渠道，修复关联粒度后才有准确总额。" }
    ],
    interview: [
      { question: "什么时候选广播关联？追问：文件体积很小就一定能广播吗？", answer: "我会选筛选后的稳定小侧，并看展开后的大小、任务内存和连接类型。固定输入做执行对照，比较最大进程内存、交换量和耗时。" },
      { question: "排序合并关联怎么找匹配行？追问：实际计划应该有什么证据？", answer: "同一键的两侧数据落在配对分区，分区内排序后做合并。可以看关联类型与键、两侧 Exchange 和 Sort 是否出现，并看实际执行统计。" },
      { question: "关联后的总金额为何可能变大？追问：广播能解决吗？", answer: "我先检查维表在连接键上是否有多条有效行，抽样看订单匹配次数。广播影响传输和查找方式，正确的粒度与生效区间还要单独守住。" }
    ]
  },
  {
    id: "spark-skew", unit: "spark",
    title: "Spark 数据倾斜与长尾处理",
    objective: "从任务分布定位热点，并在可验证的口径下拆分热键。",
    concepts: ["数据倾斜","长尾","热键","加盐","局部聚合","AQE"],
    prerequisites: ["spark-join"],
    practice: [],
    check: { question: "三项任务 Shuffle Read 接近 30 MB，一项是 8 GB。把足够多不同商家拆开后，仍剩一个热键。哪种验证最直接？", choices: ["按分发键抽样并把最大分区的高频键列出来","看 Spark UI 整个作业平均 CPU","查询执行服务器的总块设备数"], answer: 0, explanation: "先证实最重分区中是否集中一个键，再选择拆分或修正源数据。" },
    checks: [
      { question: "两块分区分别得到 3 笔、总额 18 元，和 7 笔、总额 52 元。最终客单价怎么算？", choices: ["(6 + 52 / 7) / 2","(18 + 52) / (3 + 7)","(18 + 52) / 2"], answer: 1, explanation: "平均值要按原始记录数加权，总额 70 元除以 10 笔。" },
      { question: "报表已能拆成盐桶求和，调优验收要留哪些结果？", choices: ["只记最大分区的任务时长","只记录整个报表的总成交额","对照逐商家金额与笔数，同时比较任务长尾和交换字节"], answer: 2, explanation: "分布和业务结果都要核对，避免把漏算或换口径当提速。" }
    ],
    interview: [
      { question: "怎样区分倾斜和某台节点慢？追问：两个场景的调优分别看什么？", answer: "同时看分区输入量、任务时长和所在节点。大读入伴随少数长尾先查热点键。读入相近但同一节点慢，观察任务换节点与资源指标。" },
      { question: "给热键加盐为什么有效？追问：怎么算平均值？", answer: "同一个门店先均匀拆成几份，各算小计，最后去掉盐合并。平均值需要保留总和及计数，再作除法。" },
      { question: "关联有倾斜时先看什么？追问：盲目让两侧独立打盐会怎样？", answer: "先看关联粒度、热键和 AQE 执行指标。两侧独立给盐可能让同一业务键的配对记录落在不同分区，出现漏匹配。" }
    ]
  },
  {
    id: "spark-memory", unit: "spark",
    title: "Spark 内存与运行指标",
    objective: "分清 Driver、Executor 的内存问题，用指标验证缓存、并发与分区大小的取舍。",
    concepts: ["内存峰值","缓存","Spill","GC","容器开销","Spark UI"],
    prerequisites: ["spark-plan","spark-skew"],
    practice: [],
    check: { question: "表结果只供发布和核对。Driver 收整个表时失去响应，先怎么改？", choices: ["给 Executor 多分几个槽位","在计算端做汇总和落盘，Driver 只取核对摘要","把全部明细先按订单号排序再 collect"], answer: 1, explanation: "失去响应发生在集中取回结果，先去除该内存热点。" },
    checks: [
      { question: "一项排序任务耗时长并伴随 3 GB Spill，其余任务都较快，该做什么？", choices: ["给 Driver 加内存，再复跑原计划","持久化整个排序结果，观察缓存命中","核对对应任务的分区字节和键分布，再决定调优"], answer: 2, explanation: "单项任务偏重先定位输入和热点，才能选择调整。" },
      { question: "清洗昂贵，两份报表确实读同一个窄的清洗结果。缓存方案的收尾如何设计？", choices: ["比较重复计算的下降与存储开销，完成后释放缓存","为了保留快照，应用退出后依赖这一缓存","在两个报表分别缓存全部上游原始字段"], answer: 0, explanation: "缓存应按收益决定范围，最后释放执行期间不再用的持久化结果。" }
    ],
    interview: [
      { question: "Driver OOM 和 Executor OOM 怎么区别？追问：各自最先看哪条证据？", answer: "我先找失败的进程和堆栈。Driver 常查 collect 和结果体积。Executor 查该任务输入、排序或聚合结构，再看内存限制与同机并发。" },
      { question: "Spill 和 GC 各表示什么？追问：两者有一个变高，就必须加内存吗？", answer: "Spill 是执行中间结果落盘。GC 是 JVM 回收对象的时间。要结合任务分布和运行目标判断，先定位过大的输入与重用情况。" },
      { question: "怎么证明缓存有收益？追问：何时用目标表代替缓存？", answer: "我会记录两份报表是否重复扫描、总用时和资源开销。需要交接给其他应用或留固定版本供回算，应写入相应持久存储。" }
    ]
  },
  {
    id: "spark-sql", unit: "spark",
    title: "Spark SQL 优化与清洗口径",
    objective: "结合物理计划定位读、算、写成本，用小样本守住订单版本与过滤口径。",
    concepts: ["Catalyst","列裁剪","分区裁剪","谓词下推","SQL 窗口","执行计划"],
    prerequisites: ["spark-memory","windows"],
    practice: [],
    check: { question: "日期是表的目录分区列，按一天过滤后想确认只读目标目录，哪一项更直接？", choices: ["结果已经只有一个日期","结果有少于一百万行","读取计划与实际扫描里显示了目标日期分区"], answer: 2, explanation: "结果行可由后置过滤产生，扫描计划和运行指标才能证明裁剪。" },
    checks: [
      { question: "一单先成功 90 元，后改成功 80 元，最后取消。汇总最终成功金额，哪一步顺序有效？", choices: ["先选取消的最新记录，再判断成功状态，合计贡献为零","先过滤为成功，再取成功版本中最新的 80 元","直接汇总所有成功版本得到 170 元"], answer: 0, explanation: "应按订单使用最新记录，再用其当前状态判断是否计入。" },
      { question: "过滤减少了九成读入，Job 耗时只少两秒。下一步怎么定位？", choices: ["按照扫描比例继续加大日期过滤范围","比较 Shuffle、排序和写出等阶段的耗时与数据量","立刻关掉自适应执行以稳定用时"], answer: 1, explanation: "扫描变快后，其他开销仍可能主导全作业。" }
    ],
    interview: [
      { question: "Catalyst 与 AQE 分别做什么？追问：怎样确认 AQE 改了实际计划？", answer: "Catalyst 整理和选择查询计划，AQE 可根据部分运行时数据调整策略。我会对照初始物理计划和执行结束后的计划及指标。" },
      { question: "分区裁剪、列裁剪、谓词下推如何区分？追问：用哪份证据说明少读了数据？", answer: "分别是跳过目录分区、只取必要字段、将可支持的条件交给读取层。我在扫描节点查看这些信息并核对字节数。" },
      { question: "清洗 SQL 如何防止优化造成口径变化？追问：测试里放哪类反例？", answer: "固定样本和预期结论再改计划。例如加入先支付后取消的订单和同时间不同版本的改价单，验证最终有效状态与金额。" }
    ]
  },
  {
    id: "kafka", unit: "stream",
    title: "Kafka Topic、分区与消费组",
    objective: "用支付事件解释分区顺序、消费组进度与可用的并行度。",
    concepts: ["Topic","Partition","Broker","Offset","Consumer Group","消息键"],
    prerequisites: ["realtime"],
    practice: [],
    check: { question: "支付 A 与退款 A 要交给同一订单的累计逻辑，应如何选消息键？", choices: ["选订单 ID 并检查分区映射与事件版本","选支付与退款各自的事件类型","选处理应用的实例 ID"], answer: 0, explanation: "共同的订单键有助于同一订单事件在稳定路由下分到同一分区。" },
    checks: [
      { question: "两分区的主题，支付看板和支付归档各须看全量。常规订阅怎么配？", choices: ["两个应用共用一个组，订阅都配置两个分区","两个应用各用一个组，各自独立读取并提交位置","为一个应用用组，另一个只读组的提交记录"], answer: 1, explanation: "组内分活，组间各读各的。两个应用需要独立消费进度。" },
      { question: "P2 Offset 99，P4 Offset 5，两条都是成功支付。如何准确比较业务发生先后？", choices: ["看哪个分区编号更小","全局排序 Offset，5 的事件在前","对比来源业务时间与同时间时的明确排序规则"], answer: 2, explanation: "Offset 在各自分区内有效，业务时间从消息字段确定。" }
    ],
    interview: [
      { question: "Kafka 消费组如何分活？追问：分区少、实例多，会怎样？", answer: "常规组订阅中，同组一个分区同一时刻由一个成员负责。实例比可分配分区多时会有空闲成员，其他组的进度独立。" },
      { question: "Kafka 有序的范围是什么？追问：增加分区会影响已有订单吗？", answer: "日志顺序以分区为范围。带键记录可稳定路由到同一分区，增加分区时默认映射可能变化，迁移时还要依靠业务事件版本。" },
      { question: "Kafka 读过的消息还能再读吗？追问：保留七天有什么业务含义？", answer: "只要该位置仍保留，独立消费组或回放可重新读取。需核对保留与压缩规则，超过保留期要有已核验的归档才能补算。" }
    ]
  },
  {
    id: "kafka-replay", unit: "stream",
    title: "Kafka Offset、提交与重放",
    objective: "用故障时间线区分已读取和已完成，制定可对账的回放边界。",
    concepts: ["Kafka Offset","消费位置","提交进度","重平衡","重放","幂等"],
    prerequisites: ["kafka","incremental"],
    practice: [],
    check: { question: "按顺序完成 60、61、62、63，目标库已确认，进程准备关停。提交哪一个位置？", choices: ["63","64","60"], answer: 1, explanation: "提交值代表下次从哪里继续，63 已完成，要从 64 开始。" },
    checks: [
      { question: "日志最早仍可读 700，故障缺账的是 500 到 540。重放从哪里找数据？", choices: ["把原组偏移重置到 500，即可读到旧日志","新组 earliest 会从分区历史起点 0 开始","从已核验归档重建缺失区间，在 Kafka 恢复前先固定待对账范围"], answer: 2, explanation: "删除后的日志不因更改 Offset 而恢复，需用可信归档或来源快照。" },
      { question: "同一分区 101 和 103 已确认，102 仍未完成。哪个位置最安全？", choices: ["提交 102，等待 102 完成后再连续推进","提交 104，以免重读已经完成的 103","提交 103，因为下游已经看到 103"], answer: 0, explanation: "102 是第一个未完成位置，提交到它前面即可保留恢复机会。" }
    ],
    interview: [
      { question: "消费位置和已提交位置有什么区别？追问：已拉取但尚未写出时应恢复到哪里？", answer: "消费位置反映客户端下一次读的位置。已提交位置反映可恢复边界。我会在目标效果已被可靠确认后按分区提交下一待处理位置。" },
      { question: "为什么写库在先、提交在后会重放？追问：如何保护外部结果？", answer: "两步中间遇到故障，会从旧提交点再读。下游按事件 ID 和业务版本幂等合并，使重读保持相同的最终结果。" },
      { question: "回放为什么常用独立组和暂存表？追问：启动回放前要留哪些证据？", answer: "独立组允许与线上进度分别控制，暂存结果可以先对账。回放前验证每分区上下界、可用的保留范围和目标业务版本。" }
    ]
  },
  {
    id: "kafka-reliability", unit: "stream",
    title: "Kafka ACK、复制与重复投递",
    objective: "能解释 ACK、同步副本、幂等生产者和业务侧可靠交付的边界。",
    concepts: ["ACK","ISR","min.insync.replicas","生产者幂等","Kafka 事务","read_committed"],
    prerequisites: ["kafka-replay"],
    practice: [],
    check: { question: "生产者使用 acks=all，主题的最低 ISR 为 2，当前 ISR 只剩 leader。新写入怎么处理？", choices: ["因为总共配置 3 副本，照常确认","同步副本不足，不能按现有写入条件确认","等消费者 ACK 来补足第二份确认"], answer: 1, explanation: "写入下限检查当前同步副本，消费者进度不能代替副本确认。" },
    checks: [
      { question: "同一支付事件由两次独立业务调用分别发送，开了生产者幂等，目标如何确保只入账一次？", choices: ["使用业务支付 ID 和版本执行下游幂等","只看生产者启用了幂等","所有消息都指定相同分区并直接累加"], answer: 0, explanation: "Kafka 幂等处理生产者重试，业务的独立重发要用业务标识识别。" },
      { question: "处理结果写 Kafka 同时写外部数据库，Kafka 事务提交成功。数据库效果怎么确认？", choices: ["相信 Kafka 已一并提交数据库事务","看分区各副本都确认即可","检查数据库的提交记录、业务键及重试协议"], answer: 2, explanation: "独立数据库的效果有自己的提交边界，需要独立证据。" }
    ],
    interview: [
      { question: "acks=all 具体等谁？追问：ISR 变少但仍满足最小数会怎样？", answer: "要结合实际同步副本集合，且满足主题的 min.insync.replicas 下限。ISR 变化应另外告警，并核对是否影响后续写入。" },
      { question: "应如何解释生产者幂等？追问：接口超时后业务服务重新发事件怎么办？", answer: "幂等生产者可压制因其重试重复形成的日志记录。我仍会带稳定支付 ID 与版本，在目标入账时防业务重复。" },
      { question: "Kafka 事务可以保证什么？追问：落外部表如何做一致性验证？", answer: "可协调 Kafka 内的写出消息和消费位置。外部表要单独支持可恢复的事务或幂等，并用写完后重启等用例确认最终金额。" }
    ]
  },
  {
    id: "flink", unit: "stream",
    title: "Flink 流式任务与并行拓扑",
    objective: "画出支付输入、清洗、按键计算和写出的拓扑，解释各执行角色。",
    concepts: ["JobManager","TaskManager","Slot","Source","Sink","keyBy"],
    prerequisites: ["kafka","realtime"],
    practice: [],
    check: { question: "要同时按订单查每单累计、按门店出看板。两种聚合的分流键应怎样选？", choices: ["都选输入分区编号","都选支付状态","订单累计按订单 ID，门店看板按门店 ID"], answer: 2, explanation: "键是状态和结果的业务归属，不同视角可分别计算。" },
    checks: [
      { question: "一个解析错误的输入会让作业反复恢复，怎样保留可追查性？", choices: ["把解析异常分流并记录原始标识与原因","删除所有检查点并跳到最新位置","按金额设为 0 让它变成正常支付"], answer: 0, explanation: "异常分支保留缺失证据，同时帮助稳定处理其余输入。" },
      { question: "门店写出包含累计金额 60、90。看板要初次显示 60，随后更新到 90。目标表怎样写？", choices: ["用每次输出时间作为新键，再做 SUM","按门店和对应时间窗口更新累计行","按消息大小合并不同门店的记录"], answer: 1, explanation: "累计输出是同一汇总的不同版本，应更新同一业务行。" }
    ],
    interview: [
      { question: "讲一个典型 Flink 作业拓扑。追问：哪一步要改变数据分布？", answer: "我会从 Kafka Source 解析支付，过滤无效的，按门店 keyBy 后聚合并写出。同一门店的状态需要在一个子任务计算，keyBy 会安排路由。" },
      { question: "TaskManager、Slot 和并行度有何关系？追问：把并行度翻倍能解决热键吗？", answer: "TaskManager 承载子任务，Slot 是调度资源单位。并行度描述算子的实例数。一个键仍在对应算子的一个实例上处理，热键要单独看。" },
      { question: "怎样解释算子链？追问：知道链内所有步骤都正常，用什么来检查？", answer: "能够连续执行的转换可以链起来，减少传递开销。我会对比输入有效数、解析异常与下游输出，并检查各节点的运行指标。" }
    ]
  },
  {
    id: "flink-time", unit: "stream",
    title: "Flink 事件时间、水位与迟到修订",
    objective: "能从窗口边界和输入水位说明初版、修订和离线对账的差异。",
    concepts: ["事件时间","Watermark","滚动窗口","空闲检测","Allowed Lateness","迟到侧输出"],
    prerequisites: ["flink","windows"],
    practice: [],
    check: { question: "10:19:59.900 发生的支付，在 10:21 到达。五分钟事件窗口应该标哪一个？", choices: ["10:15 开始的窗口","10:20 开始的窗口","由消费者 Offset 除以 5 决定"], answer: 0, explanation: "按事件时间归属，10:19:59.900 仍早于 10:20。" },
    checks: [
      { question: "同时有活动输入水位 10:04、10:08、10:09，暂不考虑空闲和时间精度。何时可按水位关闭 10:00 窗？", choices: ["目前已可关闭，最高水位已到 10:09","最慢活跃输入也推进到 10:05 左右的窗口结束边界","三个活跃输入的平均水位达到 10:05 时"], answer: 1, explanation: "多输入的事件时间进度受最慢活跃输入约束。" },
      { question: "窗口初版 70 元，保留期内已有迟到修订到 85 元，之后又收到超期的 5 元。完整业务额与线上最后一版各是多少？", choices: ["85 元与 90 元","85 元与 85 元","90 元与 85 元"], answer: 2, explanation: "超期的 5 元应保留供补算，完整额 90 元，现在线上仍是 85 元。" }
    ],
    interview: [
      { question: "事件时间和处理时间分别适合什么？追问：为什么重跑会产生不同的处理时间结果？", answer: "交易归档按发生时间归窗。处理时间用于观察任务收到事件的时刻。重跑改变处理速度与机器时钟的对应关系，因此处理时间窗口可能不同。" },
      { question: "Watermark 为什么可能卡住？追问：通过什么证据设空闲阈值？", answer: "多输入进度取活跃输入的较慢水位。我会查看各分区吞吐和最长静默间隔，挑阈值后验证异常分区复活和迟到数据的去向。" },
      { question: "乱序容忍和允许迟到分别管什么？追问：初版发完还能更正吗？", answer: "乱序容忍影响水位与初版时机，允许迟到影响窗口状态保留。可在合适触发器下用窗口业务键覆盖，超期走侧输出或离线补算。" }
    ]
  },
  {
    id: "flink-state", unit: "stream",
    title: "Flink 状态、业务版本与清理",
    objective: "用受管理的状态处理重复与更正，并估算不同保留规则的影响。",
    concepts: ["Keyed State","Operator State","ValueState","MapState","State TTL","版本冲突"],
    prerequisites: ["flink-time"],
    practice: [],
    check: { question: "订单 X 最新版本是 8，金额 34。随后收到版本 7，金额 40。更新后总额应该怎样变化？", choices: ["增加 6 元","保持不变并记录或忽略旧版本","先增加 40 元，等窗口输出再去重"], answer: 1, explanation: "高版本已生效，较旧记录不能覆盖当前结果。" },
    checks: [
      { question: "作业按商家累积金额，但是部门例行升级后要改并行度。上线前要验证什么？", choices: ["两个版本并行度保持相同就够","只看升级后接收新键是否正常","用已有样本和状态恢复后核对各商家继续累计"], answer: 2, explanation: "应验证原有键状态还能准确映射，并继续处理新事件。" },
      { question: "去重状态按 1 小时 TTL 清除，业务要回放 3 小时前的支付。回放前应怎样保证结果？", choices: ["使用持久业务键防重复或独立重算后受控合并","调整窗口大小到 3 小时后直接追加","让 Kafka 重置到 3 小时前，TTL 会自动补齐历史状态"], answer: 0, explanation: "旧去重状态可能已消失，目标幂等或可信离线重算是另一道保护。" }
    ],
    interview: [
      { question: "Keyed State 与 Operator State 有何用途？追问：订单版本如何存？", answer: "每个订单独立，用 keyBy(orderId) 后的 ValueState 保存版本与金额。Operator State 面向某个并行实例的共享进度，例如部分来源的输入片段。" },
      { question: "状态 TTL 过短有什么业务后果？追问：超期补数如何校验？", answer: "早期订单的去重记录可能已经过期。补数时用目标业务键和版本保护，并比对原输出与受控回放结果。" },
      { question: "如何判断状态增长异常？追问：检查点变大一定等于状态增长吗？", answer: "结合活跃键数、单位记录更新率、状态大小和访问成本。检查点体积还可能受新增在途数据、快照方式和后端影响。" }
    ]
  },
  {
    id: "flink-checkpoint", unit: "stream",
    title: "Flink 检查点、恢复与端到端一致性",
    objective: "用可重放输入、快照和写出时间线解释一次业务效果如何得到验证。",
    concepts: ["Checkpoint","Barrier","Savepoint","检查点对齐","事务 Sink","Exactly Once"],
    prerequisites: ["flink-state","kafka-reliability"],
    practice: [],
    check: { question: "最近两次快照中，编号 14 成功，编号 15 未完成。恢复应从哪里取状态和进度？", choices: ["用 15 的来源位置和 14 的状态","从 15 的开始时刻重新读整个 Topic","用成功的快照 14 的状态及其来源位置"], answer: 2, explanation: "状态和读取位置必须来自同一个一致边界。" },
    checks: [
      { question: "跨通道对齐检查点很慢，作业存在明显下游反压。调整前先看哪些信息？", choices: ["对齐等待、Barrier 传播与写检查点用时","只看业务窗口的初版金额","只看 Kafka 生产者 ACK 的延迟"], answer: 0, explanation: "将等待上游、对齐和持久化的成本分清后，再选择针对措施。" },
      { question: "整条线从快照恢复，目标表却把 C 累计两次。下一步最该验证什么？", choices: ["Source 是否换成处理时间","目标写入是否支持检查点事务或按业务键幂等","是不是把 TaskManager 降回旧并行度"], answer: 1, explanation: "快照保护内部状态，目标副作用如何去重需要独立验证。" }
    ],
    interview: [
      { question: "Checkpoint 保存了哪些东西？追问：为什么需要可重放的来源？", answer: "它协调来源进度与算子状态等恢复材料。故障后恢复成功点，再补处理此后数据。若日志已过期，要另外准备可信归档。" },
      { question: "Checkpoint 和 Savepoint 如何选？追问：升级后能否恢复由什么确认？", answer: "日常自动容错用检查点；有计划升级可保存 Savepoint。事先测试算子 UID、序列化和连接器兼容，并用已有数据验证恢复后的生产逻辑。" },
      { question: "何为端到端 Exactly Once？追问：任务重启时事件可能被再次处理吗？", answer: "业务结果在恢复后仍只出现应有的一次效果。事件能被恢复重读。外部 Sink 需按检查点事务提交或提供适合该结果的幂等方案。" }
    ]
  },
  {
    id: "stream-incident", unit: "stream",
    title: "实时看板排障、回放与补发",
    objective: "用输入位置、事件水位、快照和写出指标定位故障并复核修订结果。",
    concepts: ["消费积压","背压","水位进度","补数","故障时间线","对账"],
    prerequisites: ["flink-checkpoint","kafka-replay"],
    practice: [],
    check: { question: "Kafka lag 与写库用时一起上升，来源接收阻塞。哪个动作最贴合现有证据？", choices: ["查目标库的锁、连接池和批处理提交情况","先拉长窗口等待时间","先把来源并行度增加两倍"], answer: 0, explanation: "写入端的慢可能逐级传向来源，应先查最下游的异常。" },
    checks: [
      { question: "线上 420 元，核对发现迟到支付 35 元、重复计入 20 元。对账确认无其他变化，新版多少？", choices: ["475 元","435 元","405 元"], answer: 1, explanation: "该加的迟到 35 元减去重复 20 元，净增 15 元。" },
      { question: "重放要修订北店的两个旧窗口，怎么避免影响其他数据？", choices: ["把整张实时表用重放结果覆盖","将两窗重放输出追加，由报表再猜可用版本","独立暂存并核对两窗，按门店、窗口和版本更新"], answer: 2, explanation: "先核实目标结果，再按稳定窗口键修订有差异的行。" }
    ],
    interview: [
      { question: "看板停更时排查顺序是什么？追问：Kafka lag 为零时看哪条线？", answer: "先用事件 ID 核对产生、入队、读取与输出，再看分区进度、水位、检查点和目标表。lag 为零但窗不出，优先排活跃输入水位和 Sink。" },
      { question: "背压怎么看？追问：增加上游并行度有什么后果？", answer: "我把吞吐和忙闲信息从下游往回读，确认慢的是哪个子任务或外部库。若 Sink 已到上限，给更多上游生产可能加重积压。" },
      { question: "补数完成如何向运营交代？追问：怎样证明恢复了而且修对了？", answer: "列受影响的时窗和业务口径，说明新版差额和逐条来源。监控端到端延迟回归，再核对目标仅更新预期的门店与窗口。" }
    ]
  }
]
