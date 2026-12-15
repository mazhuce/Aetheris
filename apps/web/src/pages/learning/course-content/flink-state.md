## 计算记住什么，记多久

一条支付被重复投递时，任务需要记得之前是否处理过。把当时已见过的 ID 写入受 Flink 管理的状态后，恢复才能重建同一个判断。只存在临时变量里的数据通常会在任务重启时丢掉。订单流还能用状态保存每个订单的最近版本、已付金额或等待完成的操作。先定义按什么键存放、哪些值必须恢复、何时可以删掉。

**Keyed State** 用于按 `keyBy` 分组的数据。算子在处理一个键时读写对应键的状态。可以将订单的最新版本和金额写入 `ValueState`，也可以用 `MapState` 记条目映射。**Operator State** 以算子的并行子任务为范围，例如一些来源实现记录它需要跟踪的输入片段。扩缩容时，两种状态的重分配规则不同，具体看实现方式和类型。换并行度前保留测试样本，确认新任务读到原来各键的值。

<!-- drill: flink-state-key -->

## 最先分清重发和更正

订单 A 的版本 1 金额 80，第一次收到时写入 80。版本 1 重投时应保持同样的业务结果。随后版本 2 把金额更正为 60，更新后应该是 60。若下游维护全店合计，状态可以算出增量 -20。紧接着较晚到达的版本 1 也应被视为旧记录。识别逻辑可用稳定订单 ID、单调版本和事件来源。若同一版本出现不同金额，保留冲突样本并查上游，不做无依据的覆盖。

<!-- drill: flink-state-version -->

纸上推演可读下面伪代码。它展示思路，真实 Flink 1.20 实现还要处理状态对象和序列化、各种更新操作、外部 Sink 的语义。

~~~text
keyBy(order_id)
onEvent(order):
    previous = stateOfCurrentKey
    if previous is missing or order.version > previous.version:
        oldAmount = previous.amount if present else 0
        put order.version and order.amount into state
        output order_id, order.version, order.amount, order.amount - oldAmount
    else if order.version equals previous.version and amounts differ:
        output the conflict for reconciliation
~~~

<!-- drill: flink-state-change -->

## 状态体积从哪里来

如果每秒遇到 100 个新订单，保存 2 小时，粗略估算是 720000 个存活键。若序列化后每个条目平均 80 字节，纯内容约为 57.6 MB。实际大小还要看后端、索引、定时器、保留策略和数据分布，不能只按这项估预算。优先确认状态键数和增长趋势，再看访问延迟与检查点增长。状态后端负责运行时存取，检查点存储负责持久保存恢复材料。

状态 TTL 可以限制某些状态的可见时长。Flink 1.20 的状态 TTL 以处理时间工作，配置也会影响到期后的可见性和物理清理。若业务要求按事件时间保留到关账日，应另设计事件时间定时器或业务清理逻辑。TTL 太短时，旧数据回放可能命中已经清掉的记录，需要外部持久唯一键或专门补数流程。TTL 太长也可能带来持续累积的资源压力。

<!-- drill: flink-state-ttl -->

## 独立练习

依次读 `X v1 30`、`Y v1 20`、`X v3 40`、`X v2 35`、`Y v1 20`。在纸上逐步记两份状态和每次营业额的变化。期望输出增量为 +30、+20、+10，后两项不变化，最终 X 是 40、Y 是 20、总额 60。模拟状态丢失再只重读末尾两条，会错误接受 X 的旧版本。写下你会从哪份状态与位置一起恢复，以及业务表应如何阻止旧版本覆盖新结果。

<!-- drill: flink-state-validation -->

有状态作业还要对空值以及删除事件约定归属。订单取消可能是版本增加后把应计金额置零，这时应把原金额完整冲回，并留下已处理新版本的记录。如果随手删掉状态，迟到的旧成功版本可能再次加回原金额。另一次实际事件可能是业务希望彻底删除个人信息，此时需要依照数据契约设计删除和回放机制。至少要在练习里补一条取消和一条旧版本，在预期状态表里列出有效金额、最后版本和后来重读时的动作，帮助复核这两种处理。

延伸阅读 [Apache Flink 1.20 状态 API 与 TTL](https://nightlies.apache.org/flink/flink-docs-release-1.20/docs/dev/datastream/fault-tolerance/state/) · [有状态处理和恢复](https://nightlies.apache.org/flink/flink-docs-release-1.20/docs/concepts/stateful-stream-processing/)
