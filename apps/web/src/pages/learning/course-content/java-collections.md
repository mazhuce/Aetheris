## 为什么一张报表会同时使用三种集合

支付流在内存里要完成保存输入顺序、识别事件重复、按门店汇总。可以用 `List` 保存完整顺序和重复条目，用 `Set` 判断唯一业务键，用 `Map` 按门店保存当前小计。集合的用途首先取决于数据粒度。例如两笔 8000 分的订单可以同时合法。若用金额放进 Set，会把它们当成一笔，去重时应根据支付 ID 或业务约定的复合键。

<!-- drill: java-collections-list -->

HashSet 和 HashMap 的键判断依赖 `equals` 与 `hashCode` 的一致约定。复合键可以用包含订单号与版本的 record。加入哈希集合后不要再修改用于判断键相等的字段，否则以后按同一对象也可能找不到。HashMap 没有稳定迭代顺序的承诺。交付到文件时可以根据业务键排序，或用 TreeMap 保持键顺序。LinkedHashMap 可以维护插入顺序，适合强调到达次序的其他输出。

<!-- drill: java-collections-key -->

## 按支付号去重，再汇总

下面是完整的 JDK 17 示例，假设重复支付 ID 的字段相同。本示例各自保存事件处理的粒度和报表汇总粒度。保存为 `ShopTotals.java` 后执行 `java ShopTotals.java`。门店键有可比较的固定格式，使用 TreeMap 输出，便于连续运行比对。

~~~java
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

public class ShopTotals {
    record Paid(String id, String shop, long cents) {}

    public static void main(String[] args) {
        var records = List.of(
            new Paid("P1", "north", 1200),
            new Paid("P2", "north", 1200),
            new Paid("P1", "north", 1200),
            new Paid("P3", "south", 800)
        );
        Set<String> seen = new HashSet<>();
        Map<String, Long> totals = new TreeMap<>();
        for (Paid row : records) {
            if (seen.add(row.id())) {
                totals.merge(row.shop(), row.cents(), Math::addExact);
            }
        }
        totals.forEach((shop, amount) -> System.out.println(shop + "=" + amount));
    }
}
~~~

<!-- drill: java-collections-merge -->

预期输出 `north=2400`、`south=800`。本例首见 P1 后发现重复，第二份 P1 被跳过。P2 与 P1 价格相同但 ID 不同，仍然计入。真实系统收到同一支付 ID 但金额不同，应查看版本和来源规则。用 Map 保留最高版本时，先验证取消或改价的含义，再根据选定版本算门店合计。

<!-- drill: java-collections-order -->

## 独立练习

增加重复 P3 一行和一笔新 north 事件 P4 金额 600。结果应是 `north=3000` 和 `south=800`。随后试着把 TreeMap 换成 HashMap，核对金额还对，同时构造不同的键与输入顺序。一次运行看似有序也不能把当前顺序当作合同。最后设计复合键例子，门店报表要按业务日期、门店两列合并。可用记录类型 `record ShopDay(String day, String shop) {}` 表达，并为顺序另外指定 Comparator。纸面预期是北店两天各有一个键，不会汇入同一天。

<!-- drill: java-collections-version -->

理解键是否正确，比记住方法名更容易解决线上问题。假设门店代码由地区号码和店编号拼成，两个地区都可能有名为北店的商铺，只用名称汇总会混在一起。若需求改为给一家公司出总表，应在报表的第二步用地区和门店编号还原清楚，再按公司关系滚动汇总。为了确认不会重复，可在样本中放两家同名门店，并记录每家对应的支付号和所属地区。这样的反例可以检查代码到底用了哪个字段作为键。

相同事件遇到修改时，也要区分想保留历史还是只关心最新。审计需要逐条查看变化，适合保留事件列表并给每条加版本。最新快照用 Map 按支付 ID 查出最高版本，再汇总一次。若是逐条更新门店小计，同时要把旧金额从原门店扣回。此时即使 newAmount 和 oldAmount 相同，也可能涉及门店迁移。应事先确认业务是否允许迁移。回归样本可以加入「总额不变但门店改变」，用来证明不仅全局金额合理，分组也分正确了。

集合选择还有容量约束。原始 List、业务 ID 的 Set 和门店 Map 会同时活在内存。原始输入如果只用于聚合，可以逐条消费，不必长期保留所有对象。需要跨时间去重时则要从业务的重放周期估算去重键数量。报告内存时先记录输入条目、唯一键和门店数，再讨论为任务划多少空间。这样可解释为什么相同行数的两天输入，内存占用也会因为唯一支付号数量不同而变化。

延伸阅读 [JDK 17 Map API](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/util/Map.html) · [JDK 17 Set API](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/util/Set.html)
