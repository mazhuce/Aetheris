package com.aetheris.learning.service;

import com.aetheris.learning.config.LearningProperties;
import com.aetheris.learning.model.LearningModels;
import com.aetheris.learning.repository.LearningRepository;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Optional;

/**
 * M2 的分级提示先走规则引擎：基于任务定义、静态策略与最近一次判分结果，
 * 逐级给出方向、结构、拆解和自查建议，不直接输出可提交答案。
 * 阶段 2 接入 AI 导师后，规则提示作为兜底与事实约束。
 */
@Service
public class TutorService {

    private final LearningRepository repository;
    private final SubmissionService submissionService;
    private final AiTutorClient aiTutorClient;
    private final LearningProperties properties;

    public TutorService(LearningRepository repository, SubmissionService submissionService,
                        AiTutorClient aiTutorClient, LearningProperties properties) {
        this.repository = repository;
        this.submissionService = submissionService;
        this.aiTutorClient = aiTutorClient;
        this.properties = properties;
    }

    /** AI 导师对话：有模型走模型，无模型走规则兜底；对话全文落库，便于教师复盘。 */
    public LearningModels.TutorChatView chat(long uid, String labCode, String message) {
        LearningModels.LabRecord lab = publishedLab(labCode);
        if (message == null || message.isBlank()) {
            throw new IllegalArgumentException("请输入问题");
        }
        String question = message.strip();
        if (question.length() > 2000) {
            throw new IllegalArgumentException("单次提问不能超过 2000 字");
        }
        int quota = Math.max(1, properties.getTutor().getMaxChatsPerLab());
        boolean quotaExceeded = !repository.claimTutorQuota(uid, labCode, question, quota);
        LearningModels.GradingView last = submissionService.lastResult(uid, labCode);
        String lastSql = repository.latestSubmissionSql(uid, labCode).orElse("");
        String model = aiTutorClient.enabled() ? properties.getAi().getModel() : "rule-based";
        boolean fallback = true;
        String reply;
        var answer = quotaExceeded
                ? Optional.<AiTutorClient.Answer>empty()
                : aiTutorClient.complete(systemPrompt(lab), userPrompt(question, lastSql, last));
        if (answer.isPresent()) {
            reply = answer.get().content();
            model = answer.get().model();
            fallback = false;
        } else if (quotaExceeded) {
            model = "rule-based";
            reply = "本任务的 AI 导师对话已达到上限（" + quota + " 条），已切换为规则导师。"
                    + ruleReply(lab, last, question);
        } else {
            model = "rule-based";
            reply = ruleReply(lab, last, question);
        }
        repository.insertTutorMessage(uid, labCode, "assistant", reply, model);
        return new LearningModels.TutorChatView(reply, model, fallback,
                repository.listTutorMessages(uid, labCode, 20));
    }

    public List<LearningModels.TutorMessageView> history(long uid, String labCode) {
        publishedLab(labCode);
        return repository.listTutorMessages(uid, labCode, 30);
    }

    /** 导师入口与学习目录共享发布边界，未发布内容不得通过提示或对话读取。 */
    private LearningModels.LabRecord publishedLab(String labCode) {
        LearningModels.LabRecord lab = repository.findLab(labCode)
                .orElseThrow(() -> new IllegalArgumentException("实验任务不存在：" + labCode));
        if (!"published".equals(lab.status())) {
            throw new IllegalArgumentException("实验任务尚未发布：" + labCode);
        }
        return lab;
    }

    private String systemPrompt(LearningModels.LabRecord lab) {
        return """
                你是 Aetheris 数据工程实训平台的 AI 导师，面向零基础转行学员。
                必须遵守：
                1. 绝不输出可直接提交的完整 SQL，也不猜测标准答案；
                2. 先指出问题属于哪一类（安全、结构、口径、执行错误），再给 1-3 条可执行提示；
                3. 只使用任务中出现的表和字段，不编造元数据；
                4. 用中文，控制在 300 字以内，语气直接、具体。
                任务信息：
                标题：%s
                目标：%s
                当前步骤：%s
                评分维度：%s
                """.formatted(lab.title(), safe(lab.objective()),
                lab.steps().stream().map(LearningModels.Step::title).toList(),
                lab.rubric().stream().map(item -> item.name() + " " + item.weight() + "%").toList());
    }

    private String userPrompt(String question, String lastSql, LearningModels.GradingView last) {
        String sql = lastSql == null || lastSql.isBlank() ? "（尚未提交 SQL）"
                : (lastSql.length() > 1500 ? lastSql.substring(0, 1500) : lastSql);
        String grading = last == null ? "（尚无评分）" : last.summary();
        return "学员问题：" + question + "\n最近一次 SQL：\n" + sql + "\n最近一次评分：" + grading;
    }

    private String ruleReply(LearningModels.LabRecord lab, LearningModels.GradingView last, String question) {
        if (last == null) {
            return startingHint(lab) + " 写好 SQL 后可以先提交一次，再看哪里需要改。";
        }
        if (last.passed()) {
            return "最近一次提交已经通过（" + last.score() + " 分）。下一步可以尝试：把查询改写成更易维护的 CTE，"
                    + "或对比另一种去重/聚合写法，确认结果仍然一致。";
        }
        String failure = last.items().stream().filter(item -> !item.passed())
                .map(item -> "「" + item.name() + "」：" + item.detail())
                .findFirst()
                .orElse("最近一次评分未通过，但没有返回具体评分项。");
        String summary = last.summary() == null ? "" : last.summary();
        String prefix = "当前 AI 导师不可用，先用规则导师回答。";
        if (summary.contains("SQL 执行失败")) {
            return prefix + "这次是数据库执行报错，先排查：表名/字段拼写、GROUP BY 是否完整、字符串是否用单引号。"
                    + failure + " 修正后先提交一版能跑通的查询。";
        }
        if (summary.contains("安全或语法问题")) {
            return prefix + "提交被安全检查拦下了：检查是否写了 teach. 前缀、是否包含多条语句、读任务里是否用了写关键字。"
                    + failure + " 调整后重新提交。";
        }
        String focus = question.contains("去重") ? "去重时先确认按什么键唯一、按什么时间保留最新。"
                : question.contains("口径") || question.contains("指标") ? "先把过滤条件写成注释，再逐条翻译成 WHERE。"
                : question.contains("窗口") || question.contains("排名") ? "窗口函数在 GROUP BY 之后计算；先在子查询里聚合，再加 RANK/SUM OVER。"
                : question.contains("JOIN") || question.contains("关联") || question.contains("连接") ? "关联前先确认连接键与基数，避免一对多放大行数。"
                : question.contains("排序") || question.contains("顺序") ? "核对 ORDER BY 的列与方向，注意 NULL 的默认位置。"
                : question.contains("update") || question.contains("insert") || question.contains("写入") ? "写任务先用 SELECT 核对目标行，再执行单条写语句；判分比对最终表状态。"
                : "先缩小到最小可运行查询，再逐步加聚合或窗口函数。";
        return prefix + failure + " " + focus + " 需要更细的提示可以点击“获取提示”。";
    }

    public LearningModels.HintView hint(long uid, String labCode) {
        LearningModels.LabRecord lab = publishedLab(labCode);
        int used = repository.countHints(uid, labCode);
        int max = Math.max(1, properties.getTutor().getMaxHintsPerLab());
        if (used >= max) {
            return new LearningModels.HintView(max, "提示已全部使用",
                    "可以再读一遍题目要求，或提交 SQL 看判分结果。", true);
        }
        int level = used + 1;
        String title = switch (level) {
            case 1 -> "从哪里开始";
            case 2 -> "看看上次判分";
            case 3 -> "检查 SQL 写法";
            case 4 -> "按步骤检查";
            default -> "提交前检查";
        };
        String message = switch (level) {
            case 1 -> startingHint(lab);
            case 2 -> failureHint(uid, lab);
            case 3 -> structureHint(lab);
            case 4 -> stepsHint(lab);
            default -> "SQL_WRITE".equals(lab.taskType())
                    ? "核对目标表、要写入的值和允许修改的数据范围。"
                    : "核对题目给的日期、筛选条件、计算规则、输出列和排序。";
        };
        repository.insertHint(uid, labCode, level, title);
        boolean last = level >= max;
        return new LearningModels.HintView(level, title, message, last);
    }

    private String failureHint(long uid, LearningModels.LabRecord lab) {
        LearningModels.GradingView result = submissionService.lastResult(uid, lab.code());
        if (result == null) {
            return "先提交一版 SQL。判分结果会显示哪些检查通过、哪些需要改。";
        }
        if (result.passed()) {
            return "上次已通过。可以用一两条样例数据解释你的 SQL 是怎么算出结果的。";
        }
        return result.items().stream().filter(item -> !item.passed())
                .map(item -> "「" + item.name() + "」未通过。" + item.detail())
                .findFirst()
                .orElse("请对照题目核对结果行数和列数。");
    }

    private static String startingHint(LearningModels.LabRecord lab) {
        return lab.steps().stream()
                .map(LearningModels.Step::detail)
                .filter(detail -> detail != null && !detail.isBlank())
                .findFirst()
                .orElse("SQL_WRITE".equals(lab.taskType())
                        ? "先用 SELECT 核对会修改哪些行，再按题目写一条修改语句。"
                        : "先写一个小查询，确认表和筛选条件对了，再补上计算和排序。");
    }

    private static String structureHint(LearningModels.LabRecord lab) {
        if ("SQL_WRITE".equals(lab.taskType())) {
            return "提交一条写语句，核对表名、列名和要修改的范围。";
        }
        return lab.staticPolicy().path("disallowSelectStar").asBoolean(false)
                ? "提交一条查询，在 SELECT 中逐个写出题目要求的列名。"
                : "提交一条查询，检查结果的列名和顺序是否符合题目要求。";
    }

    private static String stepsHint(LearningModels.LabRecord lab) {
        if (lab.steps().isEmpty()) return startingHint(lab);
        return String.join(" → ", lab.steps().stream().map(LearningModels.Step::title).toList());
    }

    private static String safe(String value) {
        return value == null || value.isBlank() ? "完成本任务定义的清洗与查询目标。" : value;
    }
}
