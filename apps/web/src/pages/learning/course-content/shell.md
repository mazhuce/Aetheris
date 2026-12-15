## 先把一条命令拆开验证

有三份到账文件，汇总脚本每天筛指定日期、计笔数并加金额。Shell 擅长将工具串联。端到端脚本最好把取文件、读格式、算结果和返回状态分开验证。错误输出可以单独留给日志阅读，成功结果可给后续程序继续读。以下练习用 Bash，不需要访问真实支付文件。请沿用 Linux 章节生成的 `orders.tsv`，或按下方生成一份全新的同内容样本。

~~~bash
practice_dir=$(mktemp -d)
cd "$practice_dir"
printf '%s\t%s\t%s\t%s\n' id dt cents status O1 2026-08-01 8000 paid O2 2026-08-01 2000 failed O3 2026-08-02 1500 paid > 'orders aug.tsv'
~~~

路径中允许空格。`"$input"` 会将绑定的文件名作为一个参数。只写 `$input` 可能被分成多个单词或被当作通配模式。单引号能保留里面的字面文本，双引号中变量仍会展开。在 Awk 命令中用 `-v day="$day"` 单独为程序传入值，避免把 Shell 变量和 Awk 字段符号写在同一层里。

<!-- drill: shell-quote -->

## 正确识别成功、空数据和错误

标准输出用来输出统计，标准错误用来报输入问题。返回码为 0 通常表示成功，非零应根据命令区分没有匹配和实际故障。例如 `grep` 通常用 1 表示没有匹配，2 表示错误；对账脚本要有办法把「这一批真实没有支付」和「这批输入没有到」分开。Bash 的管道默认取最后一个命令的退出状态。用 `set -o pipefail` 可看见上游命令失败，但业务上允许为空时仍须按命令语义单独处理。

<!-- drill: shell-pipe -->

下面是完整 Bash 脚本。保存成 `summarize.sh`，执行 `bash summarize.sh 'orders aug.tsv' 2026-08-01`。约定每一列没有内嵌制表符，不允许缺列，金额是非负整数分。本例只对大小已知的练习金额使用 Awk 数值。生产大整数合计需要另做精度约定。

~~~bash
#!/usr/bin/env bash
if [[ $# -ne 2 ]]
then
  printf 'usage: bash summarize.sh input.tsv YYYY-MM-DD\n' >&2
  exit 2
fi
input=$1
day=$2
if [[ ! -f "$input" || ! -r "$input" ]]
then
  printf 'cannot read input: %s\n' "$input" >&2
  exit 2
fi
awk -F '\t' -v day="$day" '
NR == 1 {
  if ($0 != "id\tdt\tcents\tstatus") bad = 1
  next
}
NF != 4 || $3 !~ /^[0-9]+$/ { bad = 1; next }
$2 == day && $4 == "paid" { count++; cents += $3 }
END {
  if (NR == 0 || bad) exit 3
  printf "day=%s paid=%d cents=%.0f\n", day, count, cents
}
' "$input"
~~~

<!-- drill: shell-fields -->

Awk 程序里的 `$0` 表示整行，`$2` 表示第二个字段，`NF` 表示当前行有多少字段。脚本用 `NR == 1` 单独核对表头。执行 `next` 后跳到下一行，因此表头不会参与金额计算。遇到坏金额先留下标记，再继续读，最后由 `END` 决定能否正式输出。报表联调时可以在自己的样本上让程序临时输出行号、字段数和状态，观察空格与制表符如何改变字段拆分。遇到 Windows 文本留下的回车或文件开头的 BOM，应先确定来源的文件格式，再选择规范化步骤或拒绝输入。样例按没有 BOM 的 UTF-8 和 Linux 换行处理。

该脚本只在读完整份输入后输出一行汇总。路径缺失时退出 2，错误表头、缺字段或非数字金额返回 3。只要表头正确且无成功支付，可以输出 0 笔、0 分。正式结果要给其他任务读取时先写独立暂存，确认退出码和输出内容后再交给发布步骤。`>` 在命令开始前会截断已有目标，因此练习应将试跑写到新路径。

<!-- drill: shell-result -->

## 独立练习

用脚本分别读取 8 月 1 日和 8 月 2 日。预期是 `paid=1 cents=8000` 与 `paid=1 cents=1500`。再查 8 月 3 日，应是 `paid=0 cents=0`。构造新文件将 O1 的金额改成 `eight`，脚本返回 3 且没有汇总。最后用不存在的文件名调用，预期返回 2。检查方式是在各命令后立刻查看 `$?`。把这四个结果作为下次改脚本的回归样本。

<!-- drill: shell-batch -->

脚本本身也要有输入契约。本例第二个参数按 `YYYY-MM-DD` 字面匹配，调用时必须传入正确格式。上线前可以补充合法日期验证，避免把拼错的日期当成真实的零支付。将来源日期范围与输入文件的业务日一起记到运行日志，必要时核对两边是否一致。还要约定是否接受重复订单、更正之前的状态以及负金额。若要跑复杂业务口径，将聚合逻辑交给熟悉该业务的计算程序，Shell 保留组织文件、传入参数、收取退出状态和安排后续动作的职责。

延伸阅读 [GNU Bash 管道与退出状态](https://www.gnu.org/software/bash/manual/html_node/Pipelines.html) · [GNU Bash 手册](https://www.gnu.org/software/bash/manual/bash.pdf)
