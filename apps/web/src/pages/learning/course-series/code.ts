import type { CourseLesson } from '../courseMap'

export const codeLessons: CourseLesson[] = [
  {
    id: "linux", unit: 'code',
    title: "Linux 文件、权限与批处理日志",
    objective: "能从工作目录、文件内容、权限与日志判断日报失败发生在哪一步。",
    concepts: ["绝对路径","相对路径","目录权限","head","wc","grep"],
    prerequisites: ["sql"],
    practice: [],
    check: { question: "交接给定时任务后找不到 inputs/day.tsv，手工运行却成功。首先核对什么？", choices: ["两种运行方式的当前目录及最终解析的文件路径","先找该文件最后修改时间","两种运行是否使用了相同的日志级别"], answer: 0, explanation: "相对路径从运行时工作目录解释。先比较程序名下的实际输入路径。" },
    checks: [
      { question: "任务账号能看到文件列表，读取日志中的指定文件却报 Permission denied。如何区分权限原因？", choices: ["只检查文件名是不是小写","检查账号对各层目录的查找权限和文件读权限","只检查日志文件的创建时间"], answer: 1, explanation: "账号需要沿路径查找到目标，也需要读内容的权限。" },
      { question: "日志最近显示 batch 21 成功，业务反馈 batch 20 未发布。哪条证据更相关？", choices: ["最新一次成功的时间","本机当前日期和时区","批次 20 的输入、校验、失败和发布记录"], answer: 2, explanation: "同一天可同时存在多个批次，按具体批次串起来才可判断。" }
    ],
    interview: [
      { question: "如何从日志定位日报为啥没发布？追问：日志最后一句是退出说明怎么办？", answer: "先用业务日和批次号找相关日志，查看第一处报错的路径或数据口径，再看下游是否执行发布。退出说明常要结合它之前的日志。" },
      { question: "Linux 的 rwx 对目录有什么含义？追问：文件能读却打不开怎么查？", answer: "文件读权限与父目录查找权限都要看。当前账号需要有权沿各层目录找到它，再去读内容。" },
      { question: "一个数据文件 wc -l 显示 1001，能确认有 1000 笔支付吗？追问：还要确认哪些条件？", answer: "它是在数换行符。需要处理表头、有效性和重复记录，最后按支付业务键和状态确认笔数。" }
    ]
  },
  {
    id: "shell", unit: 'code',
    title: "Bash 批处理、参数与退出状态",
    objective: "写带输入校验的小批处理脚本，清楚区分零结果、输入异常与成功产物。",
    concepts: ["引号","管道","标准输出","标准错误","退出状态","awk"],
    prerequisites: ["linux"],
    practice: [],
    check: { question: "脚本从变量拿路径 /tmp/task x/info.tsv，哪种写法保持为单个参数？", choices: ["awk ... $path","awk ... \"$path\"","awk ... '$path'"], answer: 1, explanation: "双引号既允许变量取值，也保持完整路径。" },
    checks: [
      { question: "命令正常读入含表头文件，行都属于其他日期。期望输出和退出状态？", choices: ["退出非零，认为文件未到","不输出任何信息，默认隐式成功","打印零笔汇总，退出成功"], answer: 2, explanation: "输入正常但目标日期没有记录，业务结果是零。" },
      { question: "只重跑成功脚本后可以发布，怎样防止 > 截断前一份结果？", choices: ["写到新的暂存文件，检查退出状态和结果后再发布","先向原文件直接输出，结束时再比对行数","让 stderr 追加到旧结果文件"], answer: 0, explanation: "先隔离候选输出，失败不会破坏已有报表。" }
    ],
    interview: [
      { question: "管道前一段失败，为什么脚本最后可能显示成功？追问：空匹配算错误吗？", answer: "Bash 默认返回最后一段状态，可用 pipefail 观察上游。空匹配要按 grep 状态和业务约定判断。" },
      { question: "Shell 脚本为什么要给变量加双引号？追问：单引号有什么不同？", answer: "双引号让展开值保留为一个参数，尤其是带空格路径。单引号通常让里面作为普通文本。" },
      { question: "如何让一个批处理有可验证的失败分支？追问：如何让发布不受影响？", answer: "缺文件、坏格式、合法零笔要各有预期。候选输出单独存，业务方只有在校验通过后读取发布版。" }
    ]
  },
  {
    id: "git-test", unit: 'code',
    title: "Git 版本、差异与回归样例",
    objective: "能交代修改了什么、即将提交什么，以及用哪些小样本确认结果。",
    concepts: ["工作区","暂存区","提交","git diff","回归样例","确定性输出"],
    prerequisites: ["shell"],
    practice: [],
    check: { question: "已暂存口径 A，后来把工作区改成口径 B。默认 git diff 展示哪个变化？", choices: ["历史提交到 B","历史提交到 A","暂存 A 到工作区 B"], answer: 2, explanation: "默认对比工作区与暂存区。查看将提交的 A 用 staged diff。" },
    checks: [
      { question: "新修复「同价订单不应被合并」。什么样的用例最能防止再次发生？", choices: ["两笔不同订单号、相同金额的成功支付，预期两笔都计入","一笔金额刚好四舍五入后的退款单","两条重复投递合并成一个业务事件"], answer: 0, explanation: "同价异单直接覆盖此前误按金额去重的错误。" },
      { question: "两次产出的数据一样，文本 diff 却总显示变动。首先检查什么？", choices: ["重新设置 Git 用户名","结果的排序、换行和动态字段是否固定","扩大测试样本到一百万行"], answer: 1, explanation: "确定性输出可减少环境差异和无关字段造成的误报。" }
    ],
    interview: [
      { question: "工作区、暂存区和提交区别是什么？追问：怎样知道下一提交会包含哪些内容？", answer: "先看工作区编辑，再看暂存快照。用 git diff --staged 可以确认相对当前提交的暂存内容。" },
      { question: "什么叫回归样例？追问：加一条金额列案例怎样才有辨识度？", answer: "样例约定输入与预期，防止曾修过的行为又错。可用两笔不同单号的同价支付，确认重复判断不认金额。" },
      { question: "程序成功退出就可以合并吗？追问：需要补哪些失败测试？", answer: "我会核对输出业务键和金额。缺文件、坏记录和半产物要各有预期，确保失败不会发布旧口径或不完整数据。" }
    ]
  },
  {
    id: "java", unit: 'code',
    title: "Java 类型、方法与金额计算",
    objective: "从一份支付数组起步，读懂类型、条件、方法以及编译与运行的边界。",
    concepts: ["基本类型","record","String.equals","条件与循环","javac","Math.addExact"],
    prerequisites: ["grain"],
    practice: [],
    check: { question: "对账输入的金额用分，超出可表示范围时要立即报告。哪种写法适合？", choices: ["用 long 和 Math.addExact 汇总","先转为 double 后直接求和","把每笔格式化成文本后拼接"], answer: 0, explanation: "整数分保留金额精度，并可以直接检测整型溢出。" },
    checks: [
      { question: "两个状态来自不同文件，但内容均为 paid。如何判断业务值相同？", choices: ["检查两个 String 的对象引用是否一样","用 String.equals 判断内容","比较两个字符串对象的创建时间"], answer: 1, explanation: "对象引用的相等与文本内容相同是两种判断。" },
      { question: "程序编译成功，但总额多了失败退款。下一步最有效的检查？", choices: ["将源文件重命名后重新编译","换更快的 JDK 版本测速度","给规则方法传入直接包含失败退款的样本，验证预期金额"], answer: 2, explanation: "编译守住类型语法，业务规则需用能触发该分支的样本验证。" }
    ],
    interview: [
      { question: "代码从源文件到运行要经过什么？追问：编译成功意味着报表正确吗？", answer: "先用 javac 生成类文件，再由 JVM 加载运行。编译检查语法和类型，报表仍要用小样本核对金额与状态。" },
      { question: "Java 比较字符串，== 和 equals 区别是什么？追问：状态可能缺失该怎么写？", answer: "对于 String，== 比对象引用，equals 比内容。可先校验状态，合法值用明确的常量调用 equals。" },
      { question: "金额为什么常用 long 分或 BigDecimal？追问：选择 long 后还需要什么检查？", answer: "整数分或十进制可以按约定精确表示金额。long 也会溢出，汇总可检测范围并事先约定上限。" }
    ]
  },
  {
    id: "java-collections", unit: 'code',
    title: "Java List、Set、Map 与聚合",
    objective: "用正确的业务键表达去重和汇总，并让复跑结果可稳定比较。",
    concepts: ["List","Set","Map","record 键","equals 与 hashCode","确定性顺序"],
    prerequisites: ["java","grain"],
    practice: [],
    check: { question: "想保留上游到达的每一条投递用于审计，包含重复。适合哪种结构？", choices: ["Set 保存支付号","List 保留完整条目序列","Map 用支付号只留当前金额"], answer: 1, explanation: "审计要求保留全部投递与顺序，List 可以承载。" },
    checks: [
      { question: "希望按门店求和并按编号输出，哪种设计更容易保证可比较？", choices: ["HashSet 保存各个金额值","HashMap 写出时使用当前遍历顺序","Map 汇总后按键明确排序"], answer: 2, explanation: "通过指定排序规则得到稳定顺序，不依赖哈希容器的遍历细节。" },
      { question: "订单号相同但版本不同，要保留所有版本用于回查。Map 的键怎么选？", choices: ["用订单号与版本组成不可变键","只用订单号","只用门店号与金额"], answer: 0, explanation: "复合键同时描述订单与版本，能避免不同版本互相覆盖。" }
    ],
    interview: [
      { question: "List、Set、Map 各适合什么？追问：原始条数和业务条数怎么同时得到？", answer: "List 保存原始顺序与投递，Set 用业务 ID 去重，Map 保存聚合。分别输出原始投递数和去重笔数。" },
      { question: "HashMap 里的键为什么一般用不可变内容？追问：用了 record 就一定安全？", answer: "分桶与相等判断依赖哈希和键字段，变化后可能找不到。record 如持有可变对象，还要关注这些字段的稳定性。" },
      { question: "TreeMap 和 HashMap 有什么区别？追问：有稳定报表顺序怎么办？", answer: "TreeMap 按约定的键顺序迭代，HashMap 没有顺序承诺。可以选择有顺序的结构或输出时显式排序。" }
    ]
  },
  {
    id: "java-io", unit: 'code',
    title: "Java 文件 IO、编码与异常",
    objective: "逐行读取 UTF-8 样本，并用行号、失败契约和资源关闭方便排查。",
    concepts: ["UTF-8","BufferedReader","try-with-resources","IOException","字段校验","行号"],
    prerequisites: ["java","linux"],
    practice: [],
    check: { question: "一行是 B 后紧跟制表符，最后一列为空。按示例用 split 并保留行尾空字段，应怎么判断？", choices: ["第二列不存在，整行按单列记录掉过","空字段自动变成 0 元","应有两列，但金额为空，按坏行报错"], answer: 2, explanation: "保留空字段让程序区分结构与内容问题，金额是否允许为空由规则决定。" },
    checks: [
      { question: "文件读到第 200 行时报格式错误，try-with-resources 块结束。Reader 怎么处理？", choices: ["关闭读取器并让异常向上层报告","留着 Reader 由下次批处理沿用","关闭 Reader 后自动将已有部分输出"], answer: 0, explanation: "资源释放与业务完成是不同路径，异常时也会关闭资源。" },
      { question: "两个系统中文门店名有一边显示乱码。首先重现什么？", choices: ["同样金额拆成多个文件后的性能","固定同一组原始字节，用约定编码在两端解码","将中文统一替换为问号后核对笔数"], answer: 1, explanation: "通过相同字节和字符集能定位解码问题，同时保留原始语义。" }
    ],
    interview: [
      { question: "字节流与字符流怎么选？追问：中文文件怎样在 Windows 与 Linux 一致？", answer: "二进制按字节读取，文本用字符集解码。写明 UTF-8 或明确规定的编码，并用同一样本在两边复核。" },
      { question: "try-with-resources 做了什么？追问：读取失败时要怎么交代？", answer: "离开块时关闭资源。失败报告里留文件和行号，按任务契约决定退出或把坏行隔离。" },
      { question: "逐行读文件就能处理无限数据吗？追问：大量去重键会怎样？", answer: "逐行减轻一次性加载，但去重集合可能持续增大。要评估业务状态范围，选择持久键、分阶段计算或受控保留。" }
    ]
  },
  {
    id: "java-jvm", unit: 'code',
    title: "JVM 内存、GC 与故障证据",
    objective: "区分堆、线程栈、进程内存及 GC，用同一输入小规模验证内存假设。",
    concepts: ["字节码","堆","线程栈","JIT","GC","内存指标"],
    prerequisites: ["java-collections","java-io"],
    practice: [],
    check: { question: "Java 每批都把文件的支付 ID 加入全局集合，从不删除。哪些条目在 GC 后仍可能占空间？", choices: ["全局集合仍能访问到的历史 ID","所有已退出方法的局部数值","仅当前记录中的字段"], answer: 0, explanation: "仍可达的历史对象不会因批次结束就被垃圾回收。" },
    checks: [
      { question: "日志出现相同方法重复了很多层，最后 StackOverflowError。先查什么？", choices: ["是否需要给队列额外分配堆空间","递归深度和终止条件","找数据库连接池等待时间"], answer: 1, explanation: "重复调用压入许多栈帧，应该先检查代码路径与输入。" },
      { question: "两个运行都设置相同 -Xmx，操作系统却显示一个进程内存更高。如何解释？", choices: ["JDK 忽略了参数，必然配置失败","相同堆上限就应报告完全一样的进程内存","线程、类元数据、本地缓冲等也占内存，需要更多指标"], answer: 2, explanation: "堆上限只说明某一类资源，不能拿来代替整个进程用量。" }
    ],
    interview: [
      { question: "堆和栈各有什么？追问：JVM 的进程总内存怎么比堆大？", answer: "对象通常分配在堆，线程用栈保存调用帧。进程还包括线程栈、类元数据和本地缓冲等，结合日志看。" },
      { question: "Java 有 GC 为什么还会内存泄漏？追问：去重容器里存着上周 ID 怎么处理？", answer: "GC 回收不可达对象。历史键一直被保留时要检查过期规则并验证补数仍能去重。" },
      { question: "批任务慢，发现 GC 频繁，要马上加堆吗？追问：需要保留哪些对照？", answer: "我会先看分配与存活状态、输入增量、线程和上次可比运行，再做单因素改动对照延迟和输出。" }
    ]
  },
  {
    id: "java-concurrency", unit: 'code',
    title: "Java 线程池、并发计数与失败回收",
    objective: "能安全并行计算两份数据，识别竞态和容量问题，确保分片结果齐全后发布。",
    concepts: ["线程池","Future","竞态","volatile","队列容量","任务中断"],
    prerequisites: ["java-jvm"],
    practice: [],
    check: { question: "两个线程对同一个普通 long 做累加，偶尔掉一笔加数。最直接的设计调整？", choices: ["加一个固定休眠错开两个任务","各自在本地求和，Future 完成后由主线程合并","增加更多线程覆盖失败次数"], answer: 1, explanation: "让计算结果不共享可变状态，并检查所有 Future 的成功和失败。" },
    checks: [
      { question: "两分片中一份 Future 报错，另一份有 120 元。要求按两分片完整发布，如何处理？", choices: ["先将 120 元当作真实结果","写入 120 元并在日志记得补齐","标记本次失败，保留已有正式版，重试前查失败分片"], answer: 2, explanation: "局部成功不足以满足完整结果要求，应把发布放在全部分片成功之后。" },
      { question: "任务提交每秒 1000 个，实际处理 100 个。若长期运行，哪项最有帮助？", choices: ["给队列上限与有解释的拒绝或退让策略，并观察积压","不断增加无界队列缓存","持续提高提交速度以减少读取等待"], answer: 0, explanation: "输入超过能力时需要可观测的背压与容量策略，防止无限堆积。" }
    ],
    interview: [
      { question: "volatile 能保证累加完全正确吗？追问：要同时更新金额与笔数怎么办？", answer: "它保证可见性，普通读改写计算仍可能互相覆盖。我会采用局部合并或设计能保护组合结果的同步。" },
      { question: "线程池的大小和队列如何选？追问：请求量长期大于吞吐时怎么处理？", answer: "要看任务资源和下游限额。队列有容量预算，超限退让并记录，防止排队无限增长。" },
      { question: "Future 完成和任务成功有何区别？追问：少一个分片怎么办？", answer: "Future 可能成功、失败或取消。拿齐有效结果再发布，失败走停止发布与定位错误路径。" }
    ]
  },
  {
    id: "java-jdbc", unit: 'code',
    title: "JDBC 参数化查询与事务边界",
    objective: "能说明连接、参数、读取与关闭的顺序，并用业务键设计安全重跑。",
    concepts: ["Connection","PreparedStatement","ResultSet","参数绑定","提交与回滚","版本键"],
    prerequisites: ["java-io","sql"],
    practice: [],
    check: { question: "业务日期和门店从用户选项得到。哪种查询构造可以分开传递值和 SQL 结构？", choices: ["拼接日期文本，转义门店","把值和表名都绑定成同一个参数","固定 SQL 中保留两个占位符，按类型分别绑定"], answer: 2, explanation: "占位符接受值，用适合的日期和字符串 API 绑定。" },
    checks: [
      { question: "一批写入合计及审计记录，第二个步骤抛错。若同一数据库事务仍未提交，如何处理？", choices: ["回滚这次事务并报告失败","提交第一个步骤，过几天再查","把第二个步骤当作成功跳过"], answer: 0, explanation: "两个目标都必须完整，失败时撤回同一事务中的本批变化。" },
      { question: "SQL 汇总没有匹配支付。怎样区分空结果与错误？", choices: ["将两个场景都打印成 0","按指标约定处理汇总空值，数据库异常保留错误路径","使用 try 捕获栈信息后继续提交"], answer: 1, explanation: "成功查询却无记录可有业务零值，异常必须与业务结果分开。" }
    ],
    interview: [
      { question: "PreparedStatement 为什么适合查日期和门店？追问：能绑定表名吗？", answer: "固定 SQL 结构，通过占位符绑定类型安全的业务值。表名属于结构，需固定选择。" },
      { question: "JDBC 怎么收尾 Connection、Statement 和 ResultSet？追问：连接池为什么仍需要 close？", answer: "按资源所有权执行关闭，负责借出的连接使用完要归还。Statement 和 ResultSet 可用 try-with-resources。" },
      { question: "两张表写回如何保证一起提交？追问：提交应答超时怎么处理？", answer: "在同一数据库事务明确提交和回滚。应答不确定时按运行标识核查事务结果，按日期和键保证可重跑。" }
    ]
  },
  {
    id: "java-pipeline", unit: 'code',
    title: "Java 支付文件清洗与日报交付",
    objective: "完成一份从输入、版本校验到候选日报的最小链路，并能验证重跑与改价。",
    concepts: ["版本归并","错误行","确定性输出","临时文件","原子移动","业务对账"],
    prerequisites: ["git-test","java-collections","java-io","java-jdbc"],
    practice: [],
    check: { question: "一单的最新版取消，但最早的版本成功。哪个顺序能得到正确贡献？", choices: ["按支付号选最新版，再按状态判断是否进入日报","先滤成功再取最后一条","两个版本取金额最大者"], answer: 0, explanation: "需要根据当前业务状态决定金额，成功旧记录不能把已取消订单加回来。" },
    checks: [
      { question: "候选文件写到一半，格式校验发现坏行。此时正式读者应该看到什么？", choices: ["本次执行已写出的半份文件","先前已经核实的正式版，新的候选不发布","把坏行和半份文件一起当最新版"], answer: 1, explanation: "候选与正式发布隔离，只有完成验证的版本才可见。" },
      { question: "修复了旧版本重放的 bug，什么案例能准确验证？", choices: ["随意加一笔新订单检查运行时间","运行空输入看到输出为零","用同一支付的最新版本后追加较低版本，核对金额不倒退"], answer: 2, explanation: "这个测试覆盖了重放较旧记录时的版本判断。" }
    ],
    interview: [
      { question: "请介绍本地小链路的设计。追问：为什么不会重复计入改价？", answer: "我验证输入字段，按支付 ID 选最高版本，再算有效结果。较旧版本无权覆盖新版本，输出方便按门店重跑对照。" },
      { question: "怎样做到失败时不影响已用于运营的结果？追问：原子移动需要确认什么？", answer: "先在候选存储里写完并校验，再按目标系统支持的方式切换。文件系统是否支持原子移动及既有目标行为要实测。" },
      { question: "如何验证处理量变大后仍正确？追问：文件逐行读完就够了吗？", answer: "我会用同一口径检查内存状态的增长和全部键的复核指标。需要跨大批次保持版本时，可考虑阶段化存储与按键检验。" }
    ]
  }
]
