package com.aetheris.learning.grading;

import com.aetheris.learning.config.LearningProperties;
import com.aetheris.learning.sandbox.SandboxDatabaseLock;
import org.springframework.stereotype.Component;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

/** Learner SQL runs with narrow privileges inside a transaction that is always rolled back. */
@Component
public class SqlSandboxExecutor {

    private static final Pattern SAFE_SCHEMA = Pattern.compile("^sb_u[1-9][0-9]{0,18}$");
    private static final String SANDBOX_ROLE = "aetheris_sandbox";
    private static final Pattern SAFE_TABLE = Pattern.compile("^[a-z_][a-z0-9_]{0,62}$");
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final int MAX_ROWS = 5000;
    private static final int MAX_COLUMNS = 128;
    private static final int MAX_CELL_CHARS = 200;

    private final DataSource dataSource;
    private final LearningProperties properties;

    public SqlSandboxExecutor(DataSource dataSource, LearningProperties properties) {
        this.dataSource = dataSource;
        this.properties = properties;
    }

    public QueryResult execute(String schema, String sql) {
        return execute(schema, sql, properties.getGrading().getStatementTimeoutMs());
    }

    public QueryResult execute(String schema, String sql, int statementTimeoutMs) {
        validateSql(sql, null);
        return inSandbox(schema, null, statementTimeoutMs, connection -> read(connection, schema, sql));
    }

    /** Query the final exercise state before rolling back both the write and the temporary grants. */
    public QueryResult executeWriteExercise(String schema, String sql, String stateQuery,
                                            int statementTimeoutMs, String targetTable) {
        if (targetTable == null || !SAFE_TABLE.matcher(targetTable).matches()) {
            throw new SqlExecutionException("写任务目标表未配置", "22023");
        }
        validateSql(sql, targetTable);
        validateSql(stateQuery, null);
        return inSandbox(schema, targetTable, statementTimeoutMs, connection -> {
            ensureWriteRelations(connection, schema, targetTable, sql);
            try (var statement = connection.prepareStatement(sql)) {
                statement.executeUpdate();
            }
            return read(connection, schema, stateQuery);
        });
    }

    private void validateSql(String sql, String targetTable) {
        if (sql == null || sql.isBlank()) {
            throw new SqlExecutionException("SQL 为空", "42601");
        }
        if (sql.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > properties.getGrading().getMaxSqlBytes()) {
            throw new SqlExecutionException("SQL 超出允许长度", "54000");
        }
        SqlGuard.requireExecutable(sql, targetTable);
    }

    @FunctionalInterface
    private interface SandboxWork {
        QueryResult run(Connection connection) throws SQLException;
    }

    private QueryResult inSandbox(String schema, String target, int requestedTimeout, SandboxWork work) {
        if (schema == null || !SAFE_SCHEMA.matcher(schema).matches()) {
            throw new SqlExecutionException("沙箱标识非法", "22023");
        }
        int timeout = Math.clamp(requestedTimeout > 0 ? requestedTimeout : properties.getGrading().getStatementTimeoutMs(),
                1, 60_000);
        try (Connection connection = dataSource.getConnection()) {
            connection.setAutoCommit(false);
            try {
                try (Statement setup = connection.createStatement()) {
                    setup.execute("SET LOCAL statement_timeout = " + timeout);
                    setup.execute("SET LOCAL lock_timeout = '8s'");
                    setup.execute("SET LOCAL idle_in_transaction_session_timeout = '70s'");
                    setup.execute("SET LOCAL work_mem = '8MB'");
                    setup.execute("SET LOCAL standard_conforming_strings = on");
                    SandboxDatabaseLock.acquire(connection, schema);
                    setup.execute("GRANT USAGE ON SCHEMA " + schema + " TO " + SANDBOX_ROLE);
                    setup.execute("GRANT SELECT ON ALL TABLES IN SCHEMA " + schema + " TO " + SANDBOX_ROLE);
                    if (target != null) {
                        setup.execute("GRANT INSERT, UPDATE, DELETE ON " + schema + "." + target + " TO " + SANDBOX_ROLE);
                    }
                    setup.execute("SET LOCAL search_path TO pg_catalog, " + schema + ", teach, pg_temp");
                    setup.execute("SET LOCAL ROLE " + SANDBOX_ROLE);
                }
                return work.run(connection);
            } finally {
                rollbackOrDiscard(connection);
            }
        } catch (SQLException failure) {
            throw translate(failure);
        }
    }

    private QueryResult read(Connection connection, String schema, String sql) throws SQLException {
        long started = System.nanoTime();
        ensureReadNode(explainPlan(connection, sql), schema);
        List<String> columns = new ArrayList<>();
        List<List<String>> rows = new ArrayList<>();
        boolean truncated = false;
        try (var statement = connection.prepareStatement(sql)) {
            statement.setMaxRows(MAX_ROWS + 1);
            statement.setFetchSize(100);
            try (ResultSet results = statement.executeQuery()) {
                ResultSetMetaData metadata = results.getMetaData();
                int count = metadata.getColumnCount();
                if (count > MAX_COLUMNS) throw new SqlExecutionException("查询输出列数超过 " + MAX_COLUMNS, "54000");
                for (int i = 1; i <= count; i++) columns.add(metadata.getColumnLabel(i));
                while (results.next()) {
                    if (rows.size() >= MAX_ROWS) {
                        truncated = true;
                        break;
                    }
                    var row = new ArrayList<String>(count);
                    for (int i = 1; i <= count; i++) row.add(normalize(results.getObject(i)));
                    rows.add(row);
                }
            }
        }
        return QueryResult.of(columns, rows, (System.nanoTime() - started) / 1_000_000, truncated);
    }

    /**
     * 读路径同样校验真实执行计划：只允许本沙箱与 teach 教学表，
     * 显式 schema（learning/pg_catalog 等）由数据库角色与计划双重拦截。
     */
    private void ensureReadNode(JsonNode node, String schema) {
        if (node == null) return;
        if (node.isObject()) {
            if ("ModifyTable".equals(node.path("Node Type").asText())) {
                throw new SqlExecutionException("只读任务不允许修改数据", "42501");
            }
            JsonNode relation = node.get("Relation Name");
            if (relation != null && relation.isTextual()) {
                JsonNode relationSchema = node.get("Schema");
                String actual = relationSchema == null ? "" : relationSchema.asText("");
                if (!schema.equals(actual) && !"teach".equals(actual)) {
                    throw new SqlExecutionException("只能查询当前沙箱与 teach 教学数据", "42501");
                }
            }
            node.fields().forEachRemaining(entry -> ensureReadNode(entry.getValue(), schema));
        } else if (node.isArray()) {
            for (JsonNode child : node) ensureReadNode(child, schema);
        }
    }

    /**
     * 静态守卫会保留双引号标识符内容，但执行计划才是最终事实：
     * 所有关系必须属于本沙箱，ModifyTable 目标必须等于任务声明的目标表。
     */
    private void ensureWriteRelations(Connection connection, String schema, String targetTable, String sql)
            throws SQLException {
        JsonNode plan = explainPlan(connection, sql);
        boolean[] targetSeen = {false};
        ensureWriteNode(plan, schema, targetTable, targetSeen);
        if (!targetSeen[0]) {
            throw new SqlExecutionException("写语句未命中任务目标表：" + targetTable, "42501");
        }
    }

    private void ensureWriteNode(JsonNode node, String schema, String targetTable, boolean[] targetSeen) {
        if (node == null) return;
        if (node.isObject()) {
            JsonNode relation = node.get("Relation Name");
            if (relation != null && relation.isTextual()) {
                JsonNode relationSchema = node.get("Schema");
                String actual = relationSchema == null ? "" : relationSchema.asText("");
                if (!schema.equals(actual)) {
                    throw new SqlExecutionException("写任务只能操作沙箱内的表", "42501");
                }
                if ("ModifyTable".equals(node.path("Node Type").asText())) {
                    if (!targetTable.equals(relation.asText())) {
                        throw new SqlExecutionException("写任务只能修改目标表：" + targetTable, "42501");
                    }
                    targetSeen[0] = true;
                }
            }
            node.fields().forEachRemaining(entry -> ensureWriteNode(entry.getValue(), schema, targetTable, targetSeen));
        } else if (node.isArray()) {
            for (JsonNode child : node) ensureWriteNode(child, schema, targetTable, targetSeen);
        }
    }

    private JsonNode explainPlan(Connection connection, String sql) throws SQLException {
        try (var statement = connection.prepareStatement("EXPLAIN (VERBOSE, FORMAT JSON, COSTS FALSE) " + sql);
             ResultSet resultSet = statement.executeQuery()) {
            if (!resultSet.next()) {
                throw new SqlExecutionException("无法解析 SQL 执行计划", "42601");
            }
            try {
                return JSON.readTree(resultSet.getString(1));
            } catch (com.fasterxml.jackson.core.JsonProcessingException malformed) {
                throw new SqlExecutionException("无法解析 SQL 执行计划", "42601");
            }
        }
    }

    private static String normalize(Object value) throws SQLException {
        if (value == null) return null;
        String text;
        if (value instanceof byte[] bytes) {
            text = HexFormatHolder.hex(bytes);
        } else if (value instanceof java.math.BigDecimal decimal) {
            text = decimal.stripTrailingZeros().toPlainString();
        } else if (value instanceof java.sql.Timestamp timestamp) {
            text = timestamp.toLocalDateTime().toString();
        } else if (value instanceof java.sql.Date date) {
            text = date.toLocalDate().toString();
        } else {
            text = String.valueOf(value);
        }
        return text.length() <= MAX_CELL_CHARS ? text : text.substring(0, MAX_CELL_CHARS);
    }

    private static final class HexFormatHolder {
        private static String hex(byte[] bytes) {
            return java.util.HexFormat.of().formatHex(bytes);
        }
    }

    private static SqlExecutionException translate(SQLException failure) {
        String state = failure.getSQLState();
        String message = switch (state == null ? "" : state) {
            case "42501" -> "SQL 引用了当前任务允许范围外的数据或操作";
            case "42601" -> "SQL 语法错误，请检查查询结构";
            case "42703" -> "查询引用的列不存在，请检查字段名和别名";
            case "42P01" -> "查询引用的表不存在，请核对任务数据集";
            case "57014" -> "SQL 执行超时，请缩小查询范围";
            case "55P03" -> "沙箱正在使用，请稍后重试";
            case "3F000" -> "沙箱已失效，请重新开始实训";
            default -> "SQL 无法在沙箱中执行，请检查类型和表达式";
        };
        return new SqlExecutionException(message, state);
    }

    private static void rollbackOrDiscard(Connection connection) throws SQLException {
        try {
            connection.rollback();
        } catch (SQLException rollbackFailure) {
            try {
                connection.abort(Runnable::run);
            } catch (SQLException closeFailure) {
                rollbackFailure.addSuppressed(closeFailure);
            }
            throw rollbackFailure;
        }
    }

    public static class SqlExecutionException extends RuntimeException {
        private final String sqlState;

        public SqlExecutionException(String message, String sqlState) {
            super(message);
            this.sqlState = sqlState;
        }

        public String sqlState() {
            return sqlState;
        }
    }
}
