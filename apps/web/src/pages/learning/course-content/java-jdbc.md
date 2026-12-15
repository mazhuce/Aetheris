## JDBC 的三个角色

JDBC 提供 Java 与关系数据库交互的接口。驱动负责向特定数据库发送请求。通常先从连接池取得 `Connection`，再用 `PreparedStatement` 表达 SQL 与参数，最后通过 `ResultSet` 读查询结果。关掉 ResultSet、语句和连接，让句柄按逆序释放。连接池中的 `close` 一般由池实现归还可用资源。配置、登录信息与环境地址由运行环境提供，无需放到样例里。

报表要按输入日期和门店查询，日期与门店都是值。参数化能将绑定值与 SQL 结构分离。按查询拼接用户字符串容易产生语法、类型和错误处理问题。动态表名与列名属于 SQL 结构，不能用普通参数位置代替。对确需选择的列可用一组业务认可的固定选项映射到固定 SQL。参数位置从 1 开始编号，绑定前先判断金额、日期类型和缺失字段。

<!-- drill: java-jdbc-bind -->

下面的 JDK 17 代码是可编译的方法片段。将它放入 `DailyLookup.java` 后可用 `javac --release 17 DailyLookup.java` 进行类型检查。执行查询还需调用者提供已授权的连接和具有示例模式的本地练习库。没有外部库也可手算下方样本。方法只管理自己创建的语句和结果，调用者负责提供的连接生命周期。用 `BigDecimal` 保留十进制金额。

~~~java
import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.LocalDate;

public class DailyLookup {
    static BigDecimal total(Connection conn, LocalDate day, String shop) throws SQLException {
        String sql = """
            SELECT SUM(amount) FROM payments
            WHERE dt = ? AND shop_id = ? AND status = 'paid'
            """;
        try (var query = conn.prepareStatement(sql)) {
            query.setObject(1, day);
            query.setString(2, shop);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) {
                    throw new SQLException("summary row missing");
                }
                BigDecimal amount = rows.getBigDecimal(1);
                return amount == null ? BigDecimal.ZERO : amount;
            }
        }
    }
}
~~~

<!-- drill: java-jdbc-results -->

## 两步写回要一起决定成败

新日报要同时写入汇总和运行凭证，如果汇总写成功、凭证写失败，运营可能将未核对的结果当正式版。当两张表在同一支持事务的数据库里，可用同一个连接和事务包住这两步。只有都成功才提交，失败则回滚。这需要在 JDBC 的事务边界上关闭自动提交并明确归还连接后的状态。具体连接池有自身管理约定。重试前需确定本次事务结果，尤其是提交应答超时场景。业务上按日期和门店设置目标唯一约束，配合版本策略可避免同批重复写入。

<!-- drill: java-jdbc-tx -->

## 独立练习

手画一份本地数据，给 `2026-08-01` 的 North 门店写 80.00 元、20.00 元两条成功、50.00 元一条失败。另加一笔 North 在 8 月 2 日成功 100.00 元。上面方法按 8 月 1 日与 North 查询返回 100.00。查无记录的 South 返回 0。再设计一条坏输入导致两步写回中的第二步在提交前失败。预期回滚后两表都没有这次的新版本。通常需要在自己的测试库验证实际驱动类型转换、事务、限制与时区。

<!-- drill: java-jdbc-resources -->

最后按问题类型留日志。找不到目标表、连接超时、参数非法或结果为零，应分别说明。调用方若退出前丢失结果，仍能用业务日、门店、版本和对应作业的执行标识对账。

<!-- drill: java-jdbc-retry -->

到真正的连接环境再检查三项行为。第一项是日期参数与目标列的类型一致。Java 的日期只有日历日，若列存的是时间戳，应选择正确的时区和半开时间范围。第二项是金额字段精度。若目标列有固定小数位，定义舍入、溢出和空值策略，以免一边记元、一边当分。第三项是读取结果的生命周期。开着查询时执行另一条重写语句可能占用额外资源，需要按连接器支持情况安排操作。

联调时可以用一份无生产数据的样本，把门店名称设为包含空格的合法文本。参数绑定会用它作为一个完整值，结果应只来自这家门店。写层另做一次模拟失败，并检查连接是否复位、批次能否回查、同一业务键重试是否出现旧版本被覆盖。大量批处理时还要观察事务持续时间与目标锁等待，避免因为一条长事务阻塞其他日常报表。

延伸阅读 [JDK 17 PreparedStatement](https://docs.oracle.com/en/java/javase/17/docs/api/java.sql/java/sql/PreparedStatement.html) · [JDK 17 Connection](https://docs.oracle.com/en/java/javase/17/docs/api/java.sql/java/sql/Connection.html)
