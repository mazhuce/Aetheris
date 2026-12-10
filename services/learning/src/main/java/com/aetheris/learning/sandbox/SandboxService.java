package com.aetheris.learning.sandbox;

import com.aetheris.learning.config.LearningProperties;
import com.aetheris.learning.model.LearningModels;
import com.aetheris.learning.repository.LearningRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Objects;
import java.util.Optional;

/**
 * Light/Medium 沙箱：共享数据库实例，按学员隔离 schema。
 *
 * <p>每个学员一个 {@code sb_u<uid>} schema，表由教学数据集复制而来；启动实验只补齐缺失表，
 * 不覆盖学员已有结果。过期由定时任务回收，避免测试期数据无限增长。</p>
 *
 * <p>Medium 档（L6 生产工程类任务）增加并发槽位：全平台同时最多
 * {@code aetheris.learning.sandbox.medium-concurrency} 个学员占用，本人复用自己的沙箱不占新槽。
 * 创建、重置、回收和判分使用相同的 PostgreSQL 事务锁。</p>
 */
@Service
public class SandboxService {

    private static final Logger log = LoggerFactory.getLogger(SandboxService.class);
    /** 与 teach schema 的教学表保持一致；新增教学表时必须同步这里，否则任务会因缺表无法判分。 */
    private static final List<String> TEMPLATE_TABLES = List.of(
            "orders_raw", "order_status_dict", "shop_dim", "users", "payments", "refunds",
            "metric_dict", "daily_arrival", "table_asset", "lineage_edge",
            "job_definition", "acceptance_gate", "task_run_log", "audit_log",
            "daily_shop_gmv", "online_shoppers", "payment_attempts",
            "order_update_events", "recon_orders", "recon_payments", "recon_refunds", "stream_payment_events");

    private final LearningRepository repository;
    private final JdbcTemplate jdbcTemplate;
    private final LearningProperties properties;
    private final TransactionTemplate transactions;

    public SandboxService(LearningRepository repository, JdbcTemplate jdbcTemplate, LearningProperties properties,
                          PlatformTransactionManager transactionManager) {
        this.repository = repository;
        this.jdbcTemplate = jdbcTemplate;
        this.properties = properties;
        this.transactions = new TransactionTemplate(transactionManager);
    }

    /** 便捷入口：按任务定义的沙箱档位启动。 */
    public LearningModels.SandboxInfo ensure(long uid, String username, String labCode) {
        return ensure(uid, username, labCode, tierOf(labCode));
    }

    /** 便捷入口：按任务定义的沙箱档位重置。 */
    public LearningModels.SandboxInfo reset(long uid, String username, String labCode) {
        return reset(uid, username, labCode, tierOf(labCode));
    }

    private String tierOf(String labCode) {
        return repository.findLab(labCode).map(LearningModels.LabRecord::sandboxTier).orElse("light");
    }

    public LearningModels.SandboxInfo ensure(long uid, String username, String labCode, String tier) {
        String schema = schemaOf(uid);
        return Objects.requireNonNull(transactions.execute(status -> {
            acquireLock(schema);
            return ensureLocked(uid, username, labCode, tier, schema);
        }));
    }

    private LearningModels.SandboxInfo ensureLocked(long uid, String username, String labCode, String tier, String schema) {
        String effectiveTier = "medium".equals(tier) ? "medium" : "light";
        Instant now = Instant.now();
        Optional<LearningModels.SandboxRow> active = repository.findActiveSandbox(uid);
        active.ifPresent(row -> verifySchema(row, schema));
        var expiry = now.plus(properties.getSandbox().getTtlHours(), ChronoUnit.HOURS);
        if (active.isPresent() && active.get().expiresAt().isAfter(now)) {
            var row = active.get();
            boolean tierUpgrade = "medium".equals(effectiveTier) && !"medium".equals(row.tier());
            if (tierUpgrade) requireMediumSlot(uid);
            createSchema(schema);
            createMissingTables(schema);
            if (labCode.equals(row.labCode()) && effectiveTier.equals(row.toInfo().tier())) return row.toInfo();
            repository.updateSandboxLab(row.id(), labCode, effectiveTier, expiry);
        } else {
            if ("medium".equals(effectiveTier)) requireMediumSlot(uid);
            if (active.isPresent()) {
                dropSchema(schema);
                repository.markSandboxDropped(active.get().id());
                repository.insertLearningEvent(uid, "sandbox_expired_recovered", null, labCode, null);
            }
            createSchema(schema);
            createMissingTables(schema);
            repository.insertSandbox(uid, username, labCode, schema, effectiveTier, expiry);
        }
        return repository.findActiveSandbox(uid).map(LearningModels.SandboxRow::toInfo)
                .orElseThrow(() -> new IllegalStateException("沙箱状态更新失败"));
    }

    private void requireMediumSlot(long uid) {
        acquireLock("medium-slots");
        int occupied = repository.countActiveMediumSandboxes(uid);
        int capacity = properties.getSandbox().getMediumConcurrency();
        if (occupied >= capacity) {
            throw new org.springframework.web.server.ResponseStatusException(
                    org.springframework.http.HttpStatus.CONFLICT,
                    "Medium 沙箱并发已满（" + occupied + "/" + capacity
                            + "），请稍后重试；已完成实验的学员可点击“重置沙箱”释放槽位。");
        }
    }

    /** 重置同一学员的 schema 和状态记录，两者在同一事务中生效。 */
    public LearningModels.SandboxInfo reset(long uid, String username, String labCode, String tier) {
        String schema = schemaOf(uid);
        return Objects.requireNonNull(transactions.execute(status -> {
            acquireLock(schema);
            repository.findActiveSandbox(uid).ifPresent(row -> {
                verifySchema(row, schema);
                repository.markSandboxDropped(row.id());
            });
            dropSchema(schema);
            LearningModels.SandboxInfo info = ensureLocked(uid, username, labCode, tier, schema);
            repository.insertLearningEvent(uid, "lab_reset", null, labCode, null);
            return info;
        }));
    }

    public int recycleExpired(int limit) {
        int recycled = 0;
        for (LearningModels.SandboxRow ref : repository.listExpiredSandboxes(limit)) {
            try {
                if (Boolean.TRUE.equals(transactions.execute(status -> recycleIfCurrent(ref)))) recycled++;
            } catch (RuntimeException failure) {
                log.warn("回收沙箱失败 id={} category={}", ref.id(), failure.getClass().getSimpleName());
            }
        }
        return recycled;
    }

    private boolean recycleIfCurrent(LearningModels.SandboxRow candidate) {
        String schema = schemaOf(candidate.learnerUid());
        acquireLock(schema);
        var active = repository.findActiveSandbox(candidate.learnerUid()).orElse(null);
        if (active == null || active.id() != candidate.id() || active.expiresAt().isAfter(Instant.now())) return false;
        verifySchema(active, schema);
        dropSchema(schema);
        repository.markSandboxDropped(active.id());
        return true;
    }

    private void acquireLock(String scope) {
        jdbcTemplate.execute((ConnectionCallback<Void>) connection -> {
            try (var settings = connection.createStatement()) {
                settings.execute("SET LOCAL lock_timeout = '8s'");
            }
            SandboxDatabaseLock.acquire(connection, scope);
            return null;
        });
    }

    private static void verifySchema(LearningModels.SandboxRow row, String schema) {
        if (!schema.equals(row.schemaName())) throw new IllegalStateException("沙箱归属校验失败");
    }

    public static String schemaOf(long uid) {
        if (uid <= 0) throw new IllegalArgumentException("非法学员标识");
        return "sb_u" + uid;
    }

    private void createSchema(String schema) {
        guard(schema);
        jdbcTemplate.execute("CREATE SCHEMA IF NOT EXISTS " + schema);
    }

    private void createMissingTables(String schema) {
        guard(schema);
        for (String table : TEMPLATE_TABLES) {
            jdbcTemplate.execute("CREATE TABLE IF NOT EXISTS " + schema + "." + table
                    + " AS TABLE teach." + table);
        }
    }

    private void dropSchema(String schema) {
        guard(schema);
        jdbcTemplate.execute("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
    }

    private static void guard(String schema) {
        if (schema == null || !schema.matches("^sb_u[1-9][0-9]{0,18}$")) {
            throw new IllegalStateException("非法沙箱 schema");
        }
    }
}
