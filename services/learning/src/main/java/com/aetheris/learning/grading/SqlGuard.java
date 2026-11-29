package com.aetheris.learning.grading;

import com.fasterxml.jackson.databind.JsonNode;
import org.postgresql.core.Parser;
import org.postgresql.core.SqlCommandType;

import java.sql.SQLException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.MatchResult;
import java.util.regex.Pattern;

/**
 * 只读 SQL 的静态审查。所有判断都基于“去掉字面量与注释后的语句”，
 * 避免把字符串里的 delete 误判为写操作，也避免用注释绕过关键字检查。
 */
public final class SqlGuard {

    private static final Pattern STAR = Pattern.compile("\\bselect\\s+\\*", Pattern.CASE_INSENSITIVE);
    private static final Pattern QUALIFIED_STAR = Pattern.compile("\\bselect\\s+[a-z_][a-z0-9_]*\\s*\\.\\s*\\*",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern READ_HEAD = Pattern.compile("^\\s*(select|with)\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern WRITE_HEAD = Pattern.compile("^\\s*(insert|update|delete)\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern TEACH_REF = Pattern.compile("\\bteach\\s*\\.", Pattern.CASE_INSENSITIVE);
    /** 学员只能访问自己的沙箱与 teach 教学数据；显式平台/系统 schema 一律拒绝。 */
    private static final Pattern PLATFORM_SCHEMA = Pattern.compile(
            "\\b(learning|mcp|metadata|quality|auth|system|workflow|ingestion|governance|serving|ai"
                    + "|pg_catalog|information_schema|pg_toast)\\s*\\.",
            Pattern.CASE_INSENSITIVE);
    /** pg_catalog 在 search_path 中隐式可见，必须按关系名拦截敏感系统表。 */
    private static final Pattern SYSTEM_RELATION = Pattern.compile(
            "\\b(pg_shadow|pg_authid|pg_roles|pg_user|pg_settings|pg_stat_activity|pg_stat_statements"
                    + "|pg_largeobject|pg_largeobject_metadata)\\b",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern DANGEROUS_FUNCTION = Pattern.compile(
            "\\b(pg_read_file|pg_read_binary_file|pg_ls_dir|lo_import|lo_export|dblink|copy)\\b",
            Pattern.CASE_INSENSITIVE);

    private static final String NAME = "\"(?:[^\"]|\"\")*\"|[\\p{L}_][\\p{L}\\p{N}_$]*";
    private static final Pattern IDENTIFIER = Pattern.compile(NAME);
    private static final Pattern TOKEN = Pattern.compile(NAME + "|[^\\s]");
    private static final Set<String> FUNCTIONS = Set.of(
            "abs", "avg", "btrim", "ceil", "ceiling", "char_length", "coalesce", "concat", "concat_ws", "count",
            "cume_dist", "date_part", "date_trunc", "dense_rank", "extract", "first_value", "floor", "greatest",
            "grouping", "lag", "last_value", "lead", "least", "left", "length", "lower", "lpad", "ltrim", "max",
            "min", "mod", "now", "nth_value", "ntile", "nullif", "octet_length", "percent_rank", "percentile_cont",
            "percentile_disc", "position", "power", "rank", "replace", "right", "round", "row_number", "rpad", "rtrim",
            "sign", "split_part", "sqrt", "stddev", "stddev_pop", "stddev_samp", "string_agg", "substr", "substring",
            "sum", "to_char", "to_date", "to_number", "translate", "trim", "trunc", "upper", "variance");
    private static final Set<String> PAREN_SYNTAX = Set.of(
            "all", "and", "any", "as", "between", "by", "cast", "char", "character", "cross", "cube", "decimal",
            "distinct", "else", "except", "exists", "filter", "from", "group", "having", "in", "intersect", "join",
            "lateral", "materialized", "not", "numeric", "on", "only", "or", "over", "partition", "precision",
            "rollup", "select", "sets", "some", "then", "time", "timestamp", "union", "using", "values", "varchar",
            "varying", "when", "where", "within");
    private static final Set<String> READ_WRITE_TOKENS = Set.of("insert", "update", "delete", "merge", "into", "create");
    private static final Set<String> UNAVAILABLE_TYPES = Set.of(
            "regclass", "regcollation", "regconfig", "regdictionary", "regnamespace", "regoper", "regoperator",
            "regproc", "regprocedure", "regrole", "regtype");

    private SqlGuard() {
    }

    /**
     * Recheck at the execution boundary, including stored course SQL. Use the driver's lexical
     * rules for statement boundaries. PostgreSQL still validates SQL syntax and object privileges.
     */
    static void requireExecutable(String sql, String writeTarget) {
        try {
            var statements = Parser.parseJdbcSql(sql, true, false, true, false, false);
            if (statements.size() != 1) {
                throw new SqlSandboxExecutor.SqlExecutionException("只允许一条 SQL 语句", "42601");
            }
            SqlCommandType type = statements.getFirst().command.getType();
            boolean valid = writeTarget == null ? type == SqlCommandType.SELECT || type == SqlCommandType.WITH
                    : type == SqlCommandType.INSERT || type == SqlCommandType.UPDATE || type == SqlCommandType.DELETE;
            if (!valid) throw new SqlSandboxExecutor.SqlExecutionException("SQL 类型超出当前任务范围", "42501");
        } catch (SQLException invalid) {
            throw new SqlSandboxExecutor.SqlExecutionException("无法识别 SQL 结构", "42601");
        }

        String code = codeOnly(sql, true);
        if (PLATFORM_SCHEMA.matcher(stripLiteralsAndComments(sql)).find()) {
            throw new SqlSandboxExecutor.SqlExecutionException("只能访问当前沙箱和教学数据", "42501");
        }
        var tokens = TOKEN.matcher(code).results().map(MatchResult::group).toList();
        Set<Integer> ctes = cteColumns(tokens);
        for (int i = 0; i < tokens.size(); i++) {
            String token = tokens.get(i);
            if (!IDENTIFIER.matcher(token).matches()) continue;
            boolean quoted = token.startsWith("\"");
            String name = quoted ? token.substring(1, token.length() - 1).replace("\"\"", "\"")
                    : token.toLowerCase(Locale.ROOT);
            if (UNAVAILABLE_TYPES.contains(name) || !quoted && "operator".equals(name)
                    || writeTarget == null && !quoted && READ_WRITE_TOKENS.contains(name)) {
                throw new SqlSandboxExecutor.SqlExecutionException("SQL 包含当前任务不允许的操作或数据类型", "42501");
            }
            if (i + 1 >= tokens.size() || !"(".equals(tokens.get(i + 1))) continue;
            boolean qualified = i > 0 && ".".equals(tokens.get(i - 1));
            if (isInsertTarget(tokens, i, name, writeTarget) || ctes.contains(i)) continue;
            if (qualified || !(FUNCTIONS.contains(name) || !quoted && PAREN_SYNTAX.contains(name))) {
                throw new SqlSandboxExecutor.SqlExecutionException("SQL 使用了课程沙箱不支持的函数或语法", "42501");
            }
        }
    }

    private static boolean isInsertTarget(List<String> tokens, int index, String name, String target) {
        if (!name.equals(target)) return false;
        int start = index > 2 && ".".equals(tokens.get(index - 1)) ? index - 2 : index;
        return start == 2 && "insert".equalsIgnoreCase(tokens.get(0)) && "into".equalsIgnoreCase(tokens.get(1));
    }

    private static Set<Integer> cteColumns(List<String> tokens) {
        Set<Integer> columns = new HashSet<>();
        for (int i = 0; i < tokens.size(); i++) {
            if (!"with".equalsIgnoreCase(tokens.get(i))) continue;
            int name = i + 1;
            if (name < tokens.size() && "recursive".equalsIgnoreCase(tokens.get(name))) name++;
            while (name + 1 < tokens.size() && IDENTIFIER.matcher(tokens.get(name)).matches()) {
                int as = name + 1;
                if ("(".equals(tokens.get(as))) {
                    as = closingParen(tokens, as) + 1;
                    if (as <= name || as >= tokens.size() || !"as".equalsIgnoreCase(tokens.get(as))) break;
                    columns.add(name);
                }
                if (!"as".equalsIgnoreCase(tokens.get(as))) break;
                int body = as + 1;
                if (body < tokens.size() && "not".equalsIgnoreCase(tokens.get(body))) body++;
                if (body < tokens.size() && "materialized".equalsIgnoreCase(tokens.get(body))) body++;
                if (body >= tokens.size() || !"(".equals(tokens.get(body))) break;
                int close = closingParen(tokens, body);
                if (close < 0 || close + 1 >= tokens.size() || !",".equals(tokens.get(close + 1))) break;
                name = close + 2;
            }
        }
        return columns;
    }

    private static int closingParen(List<String> tokens, int start) {
        int depth = 0;
        for (int i = start; i < tokens.size(); i++) {
            if ("(".equals(tokens.get(i))) depth++;
            if (")".equals(tokens.get(i)) && --depth == 0) return i;
        }
        return -1;
    }

    public record Check(String key, String label, boolean passed, String detail) {
    }

    public record Evaluation(List<Check> safety, List<Check> structure, String strippedSql) {
        public boolean safetyPassed() {
            return safety.stream().allMatch(Check::passed);
        }

        public boolean structurePassed() {
            return structure.stream().allMatch(Check::passed);
        }

        public List<String> failures() {
            List<String> messages = new ArrayList<>();
            safety.stream().filter(check -> !check.passed()).forEach(check -> messages.add(check.detail()));
            structure.stream().filter(check -> !check.passed()).forEach(check -> messages.add(check.detail()));
            return messages;
        }
    }

    public static Evaluation evaluate(String sql, JsonNode policy) {
        List<Check> safety = new ArrayList<>();
        List<Check> structure = new ArrayList<>();
        if (sql == null || sql.isBlank()) {
            safety.add(new Check("read_only", "只读查询", false, "提交内容为空，请先编写 SQL。"));
            return new Evaluation(safety, structure, "");
        }
        String stripped = stripLiteralsAndComments(sql);
        String normalized = stripped.toLowerCase(Locale.ROOT);

        boolean writeMode = policy.path("allowWrite").asBoolean(false);
        boolean headOk = (writeMode ? WRITE_HEAD : READ_HEAD).matcher(stripped).find();
        safety.add(new Check(writeMode ? "write_operation" : "read_only",
                writeMode ? "写操作" : "只读查询", headOk,
                headOk ? (writeMode ? "写语句校验通过。" : "只读查询校验通过。")
                        : (writeMode ? "只允许 INSERT / UPDATE / DELETE 开头的写语句。"
                        : "只允许 SELECT 或 WITH 开头的只读查询。")));

        int semicolons = countSemicolons(stripped);
        boolean single = semicolons == 0 || (semicolons == 1 && stripped.trim().endsWith(";"));
        safety.add(new Check("single_statement", "单条语句", single,
                single ? "单条语句校验通过。" : "只允许提交一条语句，禁止使用分号拼接多条 SQL。"));

        List<String> forbidden = new ArrayList<>();
        if (policy.has("forbiddenKeywords")) {
            for (JsonNode keyword : policy.withArray("forbiddenKeywords")) {
                String word = keyword.asText("");
                if (word.isBlank()) continue;
                if (Pattern.compile("\\b" + Pattern.quote(word.toLowerCase(Locale.ROOT)) + "\\b")
                        .matcher(normalized).find()) {
                    forbidden.add(word);
                }
            }
        }
        safety.add(new Check("no_write_keywords", "禁止写操作关键字", forbidden.isEmpty(),
                forbidden.isEmpty() ? "未发现写操作关键字。" : "包含禁止的关键字：" + String.join(", ", forbidden) + "。"));

        if (writeMode) {
            boolean teachReference = TEACH_REF.matcher(normalized).find();
            safety.add(new Check("sandbox_write_only", "仅写沙箱", !teachReference,
                    teachReference ? "写任务禁止显式引用 teach schema，请直接使用表名。" : "沙箱写入范围校验通过。"));
        }

        boolean platformSchema = PLATFORM_SCHEMA.matcher(normalized).find();
        safety.add(new Check("sandbox_only", "仅限沙箱与教学数据", !platformSchema,
                platformSchema ? "只能查询当前沙箱与 teach 教学数据，禁止显式引用平台 schema。" : "数据范围校验通过。"));

        boolean systemRelation = SYSTEM_RELATION.matcher(normalized).find();
        safety.add(new Check("no_system_relation", "禁止系统表", !systemRelation,
                systemRelation ? "禁止访问系统表（pg_shadow/pg_authid 等）。" : "系统表校验通过。"));

        boolean dangerousFunction = DANGEROUS_FUNCTION.matcher(normalized).find();
        safety.add(new Check("no_dangerous_function", "禁止文件与外部访问函数", !dangerousFunction,
                dangerousFunction ? "包含禁止的文件或外部访问函数。" : "函数使用校验通过。"));

        if (headOk && single) {
            try {
                requireExecutable(sql, writeMode ? policy.path("targetTable").asText("") : null);
            } catch (SqlSandboxExecutor.SqlExecutionException error) {
                safety.add(new Check("execution_contract", "执行范围", false, error.getMessage()));
            }
        }

        boolean disallowStar = policy.path("disallowSelectStar").asBoolean(false);
        if (disallowStar) {
            boolean star = STAR.matcher(stripped).find() || QUALIFIED_STAR.matcher(stripped).find();
            structure.add(new Check("no_select_star", "禁止 SELECT *", !star,
                    star ? "请显式列出需要的字段，不要使用 SELECT *。" : "字段投影校验通过。"));
        }

        if (policy.has("requiredPatterns")) {
            int index = 0;
            for (JsonNode node : policy.withArray("requiredPatterns")) {
                index++;
                String regex = node.asText("");
                if (regex.isBlank()) continue;
                boolean found;
                try {
                    found = Pattern.compile(regex, Pattern.CASE_INSENSITIVE | Pattern.DOTALL).matcher(stripped).find();
                } catch (RuntimeException invalidRegex) {
                    found = false;
                }
                structure.add(new Check("required_pattern_" + index, "必需结构 " + index, found,
                        found ? "结构 " + index + " 校验通过。" : "缺少必需结构：需要匹配 /" + regex + "/。"));
            }
        }

        if (policy.has("requiredColumns")) {
            int index = 0;
            for (JsonNode node : policy.withArray("requiredColumns")) {
                index++;
                String token = node.asText("").toLowerCase(Locale.ROOT).trim();
                if (token.isBlank()) continue;
                boolean found = normalized.contains(token);
                structure.add(new Check("required_column_" + index, "必需条件 " + token, found,
                        found ? "条件 " + token + " 校验通过。" : "缺少必需条件：" + token + "。"));
            }
        }
        return new Evaluation(safety, structure, stripped);
    }

    /** 去掉字符串字面量、行注释与块注释；双引号是标识符而不是字面量，必须保留内容。 */
    static String stripLiteralsAndComments(String sql) {
        return codeOnly(sql, false);
    }

    private static String codeOnly(String sql, boolean preserveIdentifierQuotes) {
        char[] chars = sql.toCharArray();
        var code = new StringBuilder(chars.length);
        for (int index = 0; index < chars.length;) {
            char ch = chars[index];
            char next = index + 1 < chars.length ? chars[index + 1] : 0;
            int end = switch (ch) {
                case '\'' -> Parser.parseSingleQuotes(chars, index, true);
                case '"' -> Parser.parseDoubleQuotes(chars, index);
                case '$' -> Parser.parseDollarQuotes(chars, index);
                case '-' -> next == '-' ? Parser.parseLineComment(chars, index) : index;
                case '/' -> next == '*' ? Parser.parseBlockComment(chars, index) : index;
                default -> index;
            };
            int length = Math.min(chars.length, end + 1) - index;
            if (ch == '"') {
                if (preserveIdentifierQuotes) code.append(chars, index, length);
                else code.append(' ').append(chars, index + 1, Math.max(0, length - 2)).append(' ');
            } else if (end != index) {
                code.append(" ".repeat(length));
            } else {
                code.append(ch);
            }
            index += length;
        }
        return code.toString();
    }

    private static int countSemicolons(String stripped) {
        int count = 0;
        for (int i = 0; i < stripped.length(); i++) {
            if (stripped.charAt(i) == ';') count++;
        }
        return count;
    }
}
