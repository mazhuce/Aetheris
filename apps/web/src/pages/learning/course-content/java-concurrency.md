## 两份输入可以独立算，最终结果要等齐

日报输入按北店、南店分成两份，每份可各自校验和求和。线程池复用线程并控制并发。主线程负责安排计算和合并结果。可以让每份任务使用自己的局部金额，再从 `Future` 取回。这样减少了线程之间争用一个可变计算结果的机会。线程的启动顺序不保证任务完成顺序，最终有排序要求时再按日期和门店统一写出。

<!-- drill: java-concurrency-race -->

共享计数器的 `total += addend` 包括读旧值、相加、写回等步骤。两个线程可能读到同一旧值，最后写回的线程覆盖先前结果。用一个 `volatile` 字段能改善可见性，复合更新仍需原子操作、锁或局部合并。如果要同时修改金额和笔数，让它们在外部始终对应，也需要更完整的同步边界。

<!-- drill: java-concurrency-volatile -->

## 等结果时留下失败证据

下面是 JDK 17 的完整小例子，存为 `ParallelAmounts.java` 再运行 `java ParallelAmounts.java`。两份输入完全在内存中，不接真实数据库。这里选择固定数量的两个任务，`newFixedThreadPool` 的等待队列在续接长流量时需要额外限制任务提交，不能直接用这个两任务例子推断生产容量。

~~~java
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

public class ParallelAmounts {
    public static void main(String[] args) throws Exception {
        var pool = Executors.newFixedThreadPool(2);
        try {
            Future<Long> north = pool.submit(() -> Math.addExact(600L, 1200L));
            Future<Long> south = pool.submit(() -> Math.addExact(900L, 300L));
            long total = Math.addExact(north.get(), south.get());
            System.out.println(total);
        } finally {
            pool.shutdown();
        }
    }
}
~~~

<!-- drill: java-concurrency-future -->

预期输出 3000。`Future.get()` 等待子任务，有异常时调用者可检查执行异常的原因。如果业务要求两个分片都完成才发布，少一份就应失败。若处理需要超时，目标是发现慢分片并阻止错误发布。取消任务还需考虑工作是否响应中断及后续提交。线程池停止后释放资源。JDK 17 示例用 `finally` 关闭线程池，保证即使获取结果失败，也执行关停动作。

<!-- drill: java-concurrency-queue -->

## 独立练习

给 north 加一条 300 元的记录。若本章金额用分，就要写 30000，预期最终是 33000 分。接着将 south 的 Lambda 替换成 `() -> { throw new IllegalStateException("south input missing"); }`，示例将报出子任务异常且没有总额。当系统有 1000 个待处理文件时，设计同时运行 2 个、等待最多 10 个任务本身如何被观察。记录正在运行数、等待长度、拒绝或退让次数与总延迟。不要忽略未完成任务，也不要用线程越多吞吐越高的假设替代计量。

<!-- drill: java-concurrency-release -->

实际处理文件时，考虑把并发边界定在「一份输入一个任务」或「一个可独立恢复的日期分片」。某些文件可能比普通文件大十倍，两条线程各一个任务也会有长尾。提交任务前先看输入分布，记录每份文件的读取量与输出。若文件很多且目标库有连接数限制，并行读取工作与写出工作可分开设上限。避免一个任务提交子任务后同时等待同一个已用满的线程池，否则子任务没有空槽，等待可能持续。

异常处理也需要具体定义。输入文件暂未到齐，可设此批待补并在上游修复后用同一批次再次运行。若字段错误，应先定位异常订单再决定隔离或全批失败。外部写入超时要确认目标是否已经收到部分内容，然后按业务键或事务状态安全续跑。若某个任务被取消，调用方应知道哪些分片已完成和哪些结果不可再发布，便于恢复后完成所有分片。

对照验证时先用单线程写一个无并发的基线结果。之后用相同的输入加线程池，检查结果稳定。若输出顺序不固定，可先按业务键排序，然后再一条条核对。导出给业务的金额应该和线程数无关。问到线程池调优，可以解释是限制写库连接，还是降低对超大文件的等待，并给出某个分片的耗时和积压作为观察指标。

延伸阅读 [JDK 17 ExecutorService](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/util/concurrent/ExecutorService.html) · [ThreadPoolExecutor](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/util/concurrent/ThreadPoolExecutor.html)
