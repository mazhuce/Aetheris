## 约定文本格式之后才读

报表原始文件可能是 UTF-8 文本，也可能带其他编码。字节流适合处理原始数据，字符读取器按约定字符集解码文本。进程运行在哪个操作系统可能改变默认字符集。交接样本应标明 UTF-8、分隔符、有无表头、金额单位与换行格式。读大型文件时逐行读取，可控制每次驻留内存。若业务还需要保留所有历史键，单靠逐行读取无法限制集合状态的大小。

<!-- drill: java-io-encoding -->

下面先将三行真实形状的模拟数据保存为 `amounts.tsv`，字段间使用一个制表符。本章示例不支持内嵌制表符、换行或引号字段。为含复杂引号的 CSV，应采用自己的格式规则和经审核的解析库。

~~~text
id	cents
A	1200
B	1800
~~~

保存以下程序为 `ReadAmounts.java`。执行 `java ReadAmounts.java amounts.tsv`。输出 3000。试着故意把 B 的金额留空。第二个参数 `-1` 让从行尾分割得到的空字段仍然存在。检查行号就能给来源方发一条清楚的反馈。示例遇到坏数据会停止并返回非零，不会把部分金额打印成成功。

~~~java
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

public class ReadAmounts {
    static long total(Path path) throws IOException {
        try (var reader = Files.newBufferedReader(path, StandardCharsets.UTF_8)) {
            if (!"id\tcents".equals(reader.readLine())) {
                throw new IOException("invalid header");
            }
            long total = 0;
            int lineNumber = 1;
            String line;
            while ((line = reader.readLine()) != null) {
                lineNumber++;
                String[] fields = line.split("\t", -1);
                if (fields.length != 2 || fields[0].isBlank() || !fields[1].matches("[0-9]+")) {
                    throw new IOException("invalid row " + lineNumber);
                }
                try {
                    total = Math.addExact(total, Long.parseLong(fields[1]));
                } catch (NumberFormatException | ArithmeticException error) {
                    throw new IOException("amount out of range on row " + lineNumber, error);
                }
            }
            return total;
        }
    }

    public static void main(String[] args) throws IOException {
        if (args.length != 1) {
            throw new IllegalArgumentException("one file path required");
        }
        System.out.println(total(Path.of(args[0])));
    }
}
~~~

<!-- drill: java-io-close -->

## 错误要留下处理方式

`try-with-resources` 离开代码块时关闭读取器，包括循环中抛异常的情况。输出也应使用同样的资源生命周期。异常要能指出是打不开、解码失败、字段错还是超过金额范围。受检异常如 IOException 需要在代码中处理或声明；像 NumberFormatException 一类运行时异常可按业务契约捕获并补充行号。有些任务把坏记录单独存起来继续跑，还要记录允许的比例或金额影响，避免「成功」掩盖实际缺失。

<!-- drill: java-io-line -->

与输出相邻的系统一般只应看到已经检验的完整结果。可先写临时文件并关闭它，校验行数与合计，再进行发布。若中途出错，仍应能保留先前的发布产物及失败证据。对本章示例，可将出入文件都限制在临时练习目录，再检查退出状态和标准输出。

<!-- drill: java-io-fail -->

## 独立练习

新增 C 800 分，输出 3800。再把 B 金额置空，预期异常提示 `invalid row 3`。把该行恢复后，将表头改成 `id amount`，预期 `invalid header`。最后只保留原表头，结果为 0。把这四种输入另存，运行顺序调换，确认坏文件在失败之后没有污染成功样本的结果。

<!-- drill: java-io-scale -->

逐行读取还有一个好处，对失败行的定位容易写进对账记录。若合成文件用十进制元表示，而接口文档约定输入是分，读取器仍能顺利认出字段文本，却不能直接按整数使用。应检查格式和单位后决定让来源修正数据还是在入口加转换。金额带小数点的样本可用来检验单位规则。另备一条表尾空行、一个是标题但没有数据的文件。前者由程序的行校验判为坏输入，后者在本例合法，金额为零。这两种状态在任务监控中应可区分。

实践中遇到文本包含逗号、换行或成对引号时，不宜沿用简单分隔逻辑。先用样本说明这些内容在源格式中属于字段还是另一条记录，验证解析完后的逻辑行号与文件行号如何对应。对来自其他部门的文件，要问清交接是否有完成标记，避免系统在对方写到一半时读入。练习可将同一份文件复制成两个名称分别运行，比较输入校验、退出状态和金额。只有验证通过的那份才能进入汇总或写出步骤。对失败样本同时保存文件名和失败行号，复核时不用依赖本机目录。

延伸阅读 [JDK 17 Files API](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/nio/file/Files.html) · [JDK 17 标准字符集](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/nio/charset/StandardCharsets.html)
