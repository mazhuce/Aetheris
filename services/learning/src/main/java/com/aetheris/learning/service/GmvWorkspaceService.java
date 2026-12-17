package com.aetheris.learning.service;

import com.aetheris.learning.grading.GmvStage;
import com.aetheris.learning.grading.QueryResult;
import com.aetheris.learning.grading.SqlSandboxExecutor;
import com.aetheris.learning.sandbox.SandboxService;
import com.aetheris.learning.support.Json;
import com.fasterxml.jackson.core.JsonProcessingException;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** 按账号与场景保留项目进度。写入已通过的查询结果，不重复执行上一阶段的学员 SQL。 */
@Service
public class GmvWorkspaceService {
    private static final List<String> STAGES = List.of("clean", "store", "daily");
    private static final String CONFLICT = "另一个页面已更新这份日报，请刷新进度后再操作。";
    private final JdbcTemplate db;
    private final SqlSandboxExecutor executor;

    // 表名只取自服务端常量。基础项目的旧接口和项目列表继续使用 V45 的记录。
    public enum Scenario {
        BASIC("learning.gmv_workspace", """
                SELECT dt, order_id, shop_id, quantity, unit_price, is_deleted::text, updated_at
                  FROM learning.gmv_source WHERE NOT late OR ? ORDER BY updated_at, order_id
                """, GmvStage.CLEAN, GmvStage.STORE, GmvStage.DAILY),
        MULTI_DAY("learning.gmv_multi_workspace", """
                SELECT dt, order_id, shop_id, quantity, unit_price, is_deleted::text, updated_at, event_id
                  FROM learning.gmv_multi_source WHERE NOT late OR ? ORDER BY late DESC, updated_at, order_id, event_id
                """, GmvStage.MULTI_CLEAN, GmvStage.MULTI_STORE, GmvStage.MULTI_DAILY);

        private final String table;
        private final String sourceSql;
        private final Map<String, GmvStage> steps;

        Scenario(String table, String sourceSql, GmvStage clean, GmvStage store, GmvStage daily) {
            this.table = table;
            this.sourceSql = sourceSql;
            this.steps = Map.of("clean", clean, "store", store, "daily", daily);
        }
    }

    public GmvWorkspaceService(JdbcTemplate db, SqlSandboxExecutor executor) {
        this.db = db;
        this.executor = executor;
    }

    public record Command(@NotBlank String action, String stage, @Size(max = 4000) String sql,
                          @NotNull @PositiveOrZero Long revision) {}
    public record Table(List<String> columns, List<List<String>> rows, boolean truncated) {
        static Table from(QueryResult result) {
            return new Table(result.columns(), result.rows(), result.truncated());
        }
    }
    public record Artifact(long revision, String sql, boolean stale, String at, Table result) {
        Artifact outdated() { return new Artifact(revision, sql, true, at, result); }
    }
    public record Run(String stage, boolean passed, String message, Table result, Long durationMs) {}
    // 收到更正时保留当时发布的实际明细和日报，供重算后逐笔核对。
    public record FirstIssue(Table orders, Table daily, String at) {}
    public record Snapshot(long revision, String dt, boolean late, Table raw,
                           Map<String, Artifact> stages, Artifact published, FirstIssue firstIssue, Run run) {}
    private record State(boolean late, Map<String, Artifact> stages, Artifact published, FirstIssue firstIssue) {}

    public Snapshot load(long uid) {
        return load(uid, Scenario.BASIC);
    }

    public Snapshot load(long uid, Scenario scenario) {
        if (!Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS(SELECT FROM learning.project WHERE code='proj-gmv' AND status='published')
                """, Boolean.class))) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "成交日报暂未开放。");
        }
        record Stored(long revision, State state) {}
        Stored saved = db.query("SELECT revision, state::text FROM " + scenario.table + " WHERE learner_uid=?",
                (rs, index) -> {
                    try {
                        State state = Json.MAPPER.readValue(rs.getString(2), State.class);
                        return new Stored(rs.getLong(1), state);
                    } catch (JsonProcessingException invalid) {
                        throw new IllegalStateException("项目记录暂时无法读取，请联系管理员。", invalid);
                    }
                }, uid).stream().findFirst().orElse(new Stored(0, new State(false, Map.of(), null, null)));
        return snapshot(scenario, saved.revision(), saved.state(), null);
    }

    private Snapshot snapshot(Scenario scenario, long revision, State state, Run run) {
        Table raw = db.query(scenario.sourceSql, rs -> {
            var metadata = rs.getMetaData();
            var columns = new ArrayList<String>();
            for (int i = 1; i <= metadata.getColumnCount(); i++) columns.add(metadata.getColumnLabel(i));
            var rows = new ArrayList<List<String>>();
            while (rs.next()) {
                var row = new ArrayList<String>(columns.size());
                // SQL NULL 必须原样交给沙箱和界面，不能转成字符串或虚构门店。
                for (int i = 1; i <= columns.size(); i++) row.add(rs.getString(i));
                rows.add(row);
            }
            return new Table(columns, rows, false);
        }, state.late());
        // 兼容基础日报的 dt 字段。多日实训以原始记录中的业务日为准，与更正到达顺序无关。
        String firstDate = raw.rows().stream().map(List::getFirst).min(String::compareTo)
                .orElseThrow(() -> new IllegalStateException("日报样本为空，请联系管理员。"));
        return new Snapshot(revision, firstDate, state.late(), raw, state.stages(), state.published(), state.firstIssue(), run);
    }

    public Snapshot apply(long uid, Command command) {
        return apply(uid, Scenario.BASIC, command);
    }

    public Snapshot apply(long uid, Scenario scenario, Command command) {
        Snapshot current = load(uid, scenario);
        if (current.revision() != command.revision()) throw new IllegalStateException(CONFLICT);
        long revision = current.revision() + 1;
        var stages = new LinkedHashMap<>(current.stages());
        Artifact published = current.published();
        FirstIssue firstIssue = current.firstIssue();
        boolean late = current.late();
        Run run = null;
        switch (command.action()) {
            case "preview", "save" -> {
                String key = command.stage();
                if (key == null || !STAGES.contains(key)) throw new IllegalArgumentException("请选择要开发的步骤。");
                int position = STAGES.indexOf(key);
                Table input = position == 0 ? current.raw() : ready(stages, STAGES.get(position - 1)).result();
                try {
                    var check = executor.checkGmvStage(SandboxService.schemaOf(uid),
                            scenario.steps.get(key), input.rows(), command.sql());
                    run = new Run(key, check.passed(), check.message(), Table.from(check.result()), check.result().durationMs());
                } catch (SqlSandboxExecutor.SqlExecutionException error) {
                    run = new Run(key, false, error.getMessage(), null, null);
                }
                if (!run.passed() || "preview".equals(command.action())) {
                    return new Snapshot(current.revision(), current.dt(), late, current.raw(), stages, published, firstIssue, run);
                }
                stages.put(key, new Artifact(revision, command.sql(), false, Instant.now().toString(), run.result()));
                for (String downstream : STAGES.subList(position + 1, STAGES.size())) {
                    stages.computeIfPresent(downstream, (ignored, previous) -> previous.outdated());
                }
                if (published != null) published = published.outdated();
            }
            case "publish" -> {
                if (published != null && !published.stale()) throw new IllegalStateException("本版日报已经发布。");
                Artifact daily = ready(stages, "daily");
                published = new Artifact(revision, daily.sql(), false, Instant.now().toString(), daily.result());
            }
            case "late" -> {
                if (late || published == null || published.stale()) {
                    throw new IllegalStateException("首次发布完成后可接收一次迟到更正。");
                }
                firstIssue = new FirstIssue(ready(stages, "clean").result(), published.result(), published.at());
                late = true;
                stages.replaceAll((ignored, previous) -> previous.outdated());
                published = published.outdated();
            }
            case "replay" -> {
                if (!late || published == null || published.stale()) {
                    throw new IllegalStateException("完成更正发布后，才可以重练。");
                }
                firstIssue = null;
                late = false;
                stages.replaceAll((ignored, previous) -> previous.outdated());
                published = published.outdated();
            }
            default -> throw new IllegalArgumentException("不支持的项目操作。");
        }

        State next = new State(late, stages, published, firstIssue);
        String json = Json.write(next);
        // 查询阶段不持有业务表锁。只在提交结果时检查本次读取的版本仍为最新。
        int changed = current.revision() == 0
                ? db.update("""
                    INSERT INTO %s (learner_uid, revision, state) VALUES (?, ?, ?::jsonb)
                    ON CONFLICT (learner_uid) DO NOTHING
                    """.formatted(scenario.table), uid, revision, json)
                : db.update("""
                    UPDATE %s SET revision=?, state=?::jsonb WHERE learner_uid=? AND revision=?
                    """.formatted(scenario.table), revision, json, uid, current.revision());
        if (changed != 1) throw new IllegalStateException(CONFLICT);
        return snapshot(scenario, revision, next, run);
    }

    private static Artifact ready(Map<String, Artifact> stages, String key) {
        Artifact artifact = stages.get(key);
        if (artifact == null || artifact.stale()) throw new IllegalStateException("上一步的结果缺失或已过期，请先重新生成。");
        return artifact;
    }
}
