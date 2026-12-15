## 把支付规则写成能运行的小程序

先写一个只算三笔支付的程序。程序必须读懂状态和金额，能说明输入哪里不合规，并输出可以核对的总额。下面用 JDK 17 的整数分作为金额。基本类型 `long` 存整数，`boolean` 存真假。把状态与金额组合起来，可以定义一个 `record`。它类似有固定字段的小数据对象，编译器会生成构造器、访问方法及值相等判断。开始前运行 `java -version` 和 `javac -version` 检查工具可用性，教材中的代码在学员自己设备的练习目录运行。

<!-- drill: java-money -->

保存为 `PaidTotal.java`。方法 `total` 的参数是支付数组，返回单位为分。增强 for 循环每次读一个对象。`Math.addExact` 在整数超出可表示范围时抛异常，避免溢出后悄悄得到一个错数。开头的两笔有效订单 3000 和 1500，第三笔失败，不记成交。

~~~java
public class PaidTotal {
    record Payment(String id, String status, long cents) {}

    static long total(Payment[] payments) {
        long paidCents = 0;
        for (Payment payment : payments) {
            if ("paid".equals(payment.status())) {
                paidCents = Math.addExact(paidCents, payment.cents());
            }
        }
        return paidCents;
    }

    public static void main(String[] args) {
        Payment[] data = {
            new Payment("A", "paid", 3000),
            new Payment("B", "paid", 1500),
            new Payment("C", "failed", 800)
        };
        System.out.println(total(data));
    }
}
~~~

<!-- drill: java-run -->

使用 `javac --release 17 PaidTotal.java` 编译，再执行 `java PaidTotal`，预期打印 `4500`。编译器将源文件变成 JVM 可加载的类文件。源文件里 public 类名与文件名要一致。编译通过说明语法和类型检查通过。运行结果仍需要跟业务口径核对，例如未支付能否被错误计入。

## 常见面试问题从这个程序拆出来

两个 `String` 可能内容一样但来自不同对象。字符串按内容比较用 `equals`。写成 `"paid".equals(status)` 时，状态缺失会返回 false。若业务要求「不允许缺状态」，还应在读入处将缺失记录计入错误输入，不要默认为失败支付。整数相减、循环和条件分支在数组的小样本中可以逐项手算。

<!-- drill: java-equals -->

把 `total` 留作纯计算方法，可以直接给它一组样本验证。将接收文件、日志和写出留在其他方法中。这样一来，修改文件格式时不必重测全部业务路径才能知道错误归在哪一步。对于需要十进制元值的接口，可以从字符串创建 `BigDecimal` 并明确精度取舍。若两笔交易均为 0.10 元，整数分的表示是每笔 10，相加为 20 分。

<!-- drill: java-method -->

## 独立练习

加入一笔 999 分的失败记录，总额仍应为 4500。把 B 金额改为 2500，应输出 5500。再清空输入数组，应输出 0。故意将文件名写成 `Report.java` 并保留 public 类名，可观察编译报错的定位方式。作为下一步，写一个单独的校验函数，报错样本包含缺少订单号、未知状态、负金额。每次错误都要能指出哪个字段出了问题。对退款是否允许用负金额，先单独确定消息格式和业务需求。

<!-- drill: java-check -->

刚上手时可以先跑一个只有一笔支付的版本，再逐步加入第二条和失败状态。假设输入中有一条状态来自外部文本，值是 `PAID` 或末尾多一个空格。贸然用条件兼容所有写法，会把上游格式错误变成难以追查的隐式规则。先记录支持的格式，再决定在读入时规范化还是返回校验错误。字段类型也有同样的取舍。订单号往往用字符串保存，数字样子并不意味着要对它做算术，像 `00031` 这样的标识转为整数会丢失前导零。

如果想在方法里报告一次错误，可以让程序带上输入行号、订单号和被拒绝的字段。对于个人练习，输出完整的合成订单号便于核对。实际任务若字段有敏感信息，只应把必要的调试标识带入日志。练习时把未知状态、空数组与极大金额分别测试，以确认方法拒绝了坏数据，又能返回没有交易时的零值。做面试讲解可依次说明输入类型、过滤逻辑、分单位与期望输出。

延伸阅读 [JDK 17 编译工具 javac](https://docs.oracle.com/en/java/javase/17/docs/specs/man/javac.html) · [Java BigDecimal](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/math/BigDecimal.html)
