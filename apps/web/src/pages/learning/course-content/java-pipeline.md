## 从读文件到生成一份候选日报

练习目标是把合成的支付更新合并成一份确定的日报。写下三条口径：同一支付取最高版本，最新版取消则归零，最后按门店加总。文件字段里金额单位是分，业务日期由文件批次说明。固定同一个输入重复运行时，两次输出内容应一致。真实执行时再决定如何发布到业务目标。命令行程序从自己的本地样本读取，产出先写标准输出供核对。

<!-- drill: java-pipeline-sequence -->

把以下合成数据保存为 UTF-8 文件 `updates.tsv`，字段间是制表符。P1 由 20 元改为 26 元，P2 的相同版本重复投递，P3 更新确认取消。P4 的 15 元照常计入。订单 ID 与门店在一次批次内保持稳定，同一个版本声明冲突时停止运行。练习数据足够小，可以在内存按支付 ID 暂存最新版本。

~~~text
id	shop	version	status	cents
P1	north	1	paid	2000
P2	north	1	paid	700
P1	north	2	paid	2600
P2	north	1	paid	700
P3	south	1	paid	100
P3	south	2	cancelled	0
P4	south	1	paid	1500
~~~

<!-- drill: java-pipeline-idempotent -->

## 写业务规则与错误分支

这是 JDK 17 完整例子，保存为 `DailyPayments.java` 后执行 `java DailyPayments.java updates.tsv`。需要确保持有的示例行确实使用制表符。通过 TreeMap 保持输出按门店排序，便于比较前后版本。示例对合法字段使用窄格式，无内嵌分隔符。若要检测所有历史版本的冲突，需要按每个事件 ID 和版本保存历史或另做输入质量检查。

~~~java
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.TreeMap;

public class DailyPayments {
    record Update(String id, String shop, long version, String status, long cents) {}

    static Update parse(String line, int index) throws IOException {
        String[] parts = line.split("\t", -1);
        if (parts.length != 5 || parts[0].isBlank() || !parts[1].matches("[a-z]+")
                || !parts[2].matches("[1-9][0-9]*") || !parts[4].matches("[0-9]+")
                || !("paid".equals(parts[3]) || "cancelled".equals(parts[3]))) {
            throw new IOException("invalid row " + index);
        }
        try {
            return new Update(parts[0], parts[1], Long.parseLong(parts[2]), parts[3], Long.parseLong(parts[4]));
        } catch (NumberFormatException error) {
            throw new IOException("number out of range on row " + index, error);
        }
    }

    public static void main(String[] args) throws IOException {
        if (args.length != 1) {
            throw new IllegalArgumentException("one input file required");
        }
        var latest = new HashMap<String, Update>();
        try (var reader = Files.newBufferedReader(Path.of(args[0]), StandardCharsets.UTF_8)) {
            if (!"id\tshop\tversion\tstatus\tcents".equals(reader.readLine())) {
                throw new IOException("invalid header");
            }
            String line;
            int index = 1;
            while ((line = reader.readLine()) != null) {
                Update update = parse(line, ++index);
                Update old = latest.get(update.id());
                if (old != null && (!update.shop().equals(old.shop())
                        || (update.version() == old.version() && !update.equals(old)))) {
                    throw new IOException("conflicting payment on row " + index);
                }
                if (old == null || update.version() > old.version()) {
                    latest.put(update.id(), update);
                }
            }
        }

        var totals = new TreeMap<String, Long>();
        for (Update update : latest.values()) {
            if ("paid".equals(update.status())) {
                totals.merge(update.shop(), update.cents(), Math::addExact);
            }
        }
        System.out.println("shop,cents");
        totals.forEach((shop, amount) -> System.out.println(shop + "," + amount));
    }
}
~~~

<!-- drill: java-pipeline-conflict -->

预期输出含标题 `shop,cents`，随后是 `north,3300` 和 `south,1500`。候选结果若要发布，写到同一目标文件系统内的暂存路径，校验后再移到正式区域。Java 的 `ATOMIC_MOVE` 依赖文件系统提供支持，已经存在的目标在原子移动下如何处理也应按实际提供者验证。实际流程可采用新版本文件名，指针切换或目标表的单次事务。若目标不能原子发布，应让读取方知道哪个版本已确认。

<!-- drill: java-pipeline-publish -->

## 独立练习

在原文件末尾再加 P1 的旧 v1，北店仍应是 3300。再给 P4 加一条 v2、1300 分，南店应变成 1300。若加入同一个当前版本但状态或金额不同的记录，程序应报错且没有日报标题。分别记录输入批次、初始样本和修订样本、有效支付事件数与全店合计。日期正确且无重复时，原样本应计三笔、4800 分。若存在大量有效支付键，下一步考虑可按键排序的外部处理或以表的唯一键分阶段合并，不能只看文件逐行读取就假定内存无界可用。

<!-- drill: java-pipeline-verify -->

练习项目提交时留下输入样本名称、程序运行命令、两行候选结果、一次冲突样本和验证方法。下一位同事先用样本重跑，再对照三笔有效支付的明细：北店 P1 当前 2600 分，P2 为 700 分，南店 P4 为 1500 分。P3 最新版取消，保存在当前版本状态中以阻止旧成功版本再入账。把每个版本都汇到门店初期可能看不出问题，新增取消和重复样本后就能测出来。

从手工命令搬到定时任务时，还要明确哪个业务日由谁提供。目录文件名可以作为批次说明，业务程序也要核对文件内日期。若下一天收到昨天的更正，可能要用昨天的更新集合重新计算，再按昨天的门店键发布新版本，并记录影响窗口。输入需要保存到什么程度，取决于统计规则能否用当前快照完整重算。

写出带逗号的结果只是样例的本地交付。若目标换成表，需要确定日期和门店的联合键、写入账号的权限、重跑幂等，以及何时将候选标为正式。做面试介绍时从实际工作顺序讲，先说明一行输入代表一个支付变更，再展示一笔改价和一笔取消，最后说用哪些差异检查防止出错。完整链路的证据是明确的输入、版本和金额。

延伸阅读 [JDK 17 文件 API](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/nio/file/Files.html) · [JDK 17 原子移动选项](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/nio/file/StandardCopyOption.html)
