## 从源代码到运行中的 JVM

`javac` 将 Java 源文件编译成类文件，JVM 加载和执行字节码。JVM 运行时会观察代码，部分经常执行的代码可以由 JIT 编译器转换为机器指令。一次启动的耗时会受到类加载和预热影响。比较用时，至少使用同一 JDK、同一输入和相同参数，多跑几次并分开记录启动和长期处理时间。

对象和数组通常分配在堆中。方法执行使用各线程的栈帧，参数、局部变量和返回过程都与栈帧有关。类元数据和本地缓冲等还占用进程的其他区域。只看 `-Xmx` 限制的堆内存，无法解释操作系统观察到的全部内存。用内存、线程和 GC 指标一起建立事实。

<!-- drill: java-jvm-heap -->

## 什么情况下内存会持续涨

每处理一个支付 ID 便加到永不清理的 HashSet，长期处理时可达对象越来越多。垃圾回收回收不再可达的对象，仍被集合引用的条目会继续占空间。看对象是否一直被某个容器持有，和看程序临时创建许多短生命周期对象，是两个方向。前者要核对去重要保留多久、是否有外部业务版本作为兜底。后者可从重复转换和批量大小看起。

<!-- drill: java-jvm-reach -->

下面的 JDK 17 示例只构造 4000 条练习数据，适合本地观察。保存成 `HeapPractice.java`，再用两条命令启动。这里用 `-Xmx64m` 控制这个练习进程的最大堆。观测对象数量来自程序输出，实际存活字节数需要用工具测量。日志有没有 GC 以及次数都取决于本次运行。

~~~java
import java.util.ArrayList;
import java.util.List;

public class HeapPractice {
    public static void main(String[] args) {
        List<byte[]> buffered = new ArrayList<>();
        for (int i = 0; i < 4_000; i++) {
            buffered.add(new byte[256]);
        }
        System.out.println("retainedRecords=" + buffered.size());
        System.out.println("payloadBytes=" + 256L * buffered.size());
    }
}
~~~

~~~text
javac --release 17 HeapPractice.java
java -Xmx64m -Xlog:gc HeapPractice
~~~

<!-- drill: java-jvm-gc -->

## 看信息再决定调什么

`java.lang.OutOfMemoryError: Java heap space` 指向堆空间配置和分配，常见第一步是排查大对象、越界批大小和长期保留的集合。反复递归引起 `StackOverflowError` 时先找重复堆栈和终止条件。Java 进程被运行容器终止时，还要查操作系统的容器事件、总内存和 CPU 限制。选工具时应只观察你自己运行的样例。对自己的运行进程可用 `jcmd` 查看适用的诊断命令和基础信息。不同命令可能有运行影响，用法和影响先查 JDK 文档。

<!-- drill: java-jvm-error -->

## 独立练习

原例会打印 `retainedRecords=4000`、`payloadBytes=1024000`。构思一个只保留最后 100 条的写法，例如队列每加一条超过 100 就丢最旧的一条。此时记录为 100，样本负载为 25600 字节。再加一道业务判断：如果这些条目用于一日内精确去重，限制成 100 条是否一定安全？答案要参考每日唯一事件量、重投的到达范围以及目标表是否能靠稳定业务键防重。记录性能优化怎样影响正确性，比背一组参数更容易向同事解释。

<!-- drill: java-jvm-evidence -->

验证运行时假设时，可单独记一张简表：输入条数、程序保留的对象数、负载字节估算、进程峰值和总处理时间。堆大小的限制、曾经使用过的堆和当前存活对象不是同一个数。对象刚分配时也可能还没回收，所以随时间形成走势才能看出长期增长。前几次运行的 CPU 和启动开销会波动，用多个相同规模的过程比较。若故障只在每天特定时间出现，还应记下同机是否有别的报表任务同时运行。

另外，用一笔合成订单确认状态缩减后是否发生重复。假设任务只留最近一百条，重投第一个支付前已经过去一百五十条新订单，任务可能忘掉第一条所对应的键。目标表如果仍按支付 ID 和版本更新，结果就可能保持一致。对这种调整至少要跑一条过期重投的例子。展示测量数据时标明代价，例如常驻状态下降但历史回查移到外部数据，面试官才能从业务需求继续追问。

延伸阅读 [JDK 17 内存故障排查](https://docs.oracle.com/en/java/javase/17/troubleshoot/troubleshooting-memory-leaks.html) · [JDK 17 jcmd](https://docs.oracle.com/en/java/javase/17/docs/specs/man/jcmd.html)
