package com.aetheris.learning.sandbox;

import com.aetheris.learning.config.LearningProperties;
import com.aetheris.learning.grading.GradingEngine;
import com.aetheris.learning.grading.SqlSandboxExecutor;
import com.aetheris.learning.repository.CourseProgressRepository;
import com.aetheris.learning.repository.LearningRepository;
import com.aetheris.learning.security.CurrentUser;
import com.aetheris.learning.service.GmvWorkspaceService;
import com.aetheris.learning.service.GmvWorkspaceService.Command;
import com.aetheris.learning.service.GmvWorkspaceService.Scenario;
import com.aetheris.learning.service.ProgressService;
import com.aetheris.learning.service.SubmissionService;
import com.aetheris.learning.support.Json;
import com.aetheris.learning.web.CourseProgressController;
import com.aetheris.learning.web.CourseExampleController;
import com.aetheris.learning.web.GlobalExceptionHandler;
import com.aetheris.learning.web.GmvWorkspaceController;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.postgresql.PGConnection;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.SQLException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@EnabledIfEnvironmentVariable(named = "AETHERIS_SANDBOX_TEST_JDBC",
        matches = "^jdbc:postgresql://127\\.0\\.0\\.1:[0-9]+/aetheris_sandbox_iteration$")
class SandboxSecurityPostgresIT {
    private static final long SECOND = 8_002L;
    private static DriverManagerDataSource source;
    private static JdbcTemplate jdbc;
    private static LearningRepository repository;
    private static SandboxService sandboxes;
    private static SqlSandboxExecutor executor;
    private static SubmissionService submissions;

    @BeforeAll
    static void migrateFromPreviousInstallation() throws Exception {
        source = new DriverManagerDataSource(System.getenv("AETHERIS_SANDBOX_TEST_JDBC"), "sandbox_fixture",
                System.getenv().getOrDefault("AETHERIS_SANDBOX_TEST_PASSWORD", ""));
        jdbc = new JdbcTemplate(source);
        Flyway.configure().dataSource(source).schemas("learning").target("38").load().migrate();
        var sample = Path.of(System.getenv("AETHERIS_TEACHING_SAMPLE_CSV"));
        try (var connection = source.getConnection(); var reader = Files.newBufferedReader(sample)) {
            long rows = connection.unwrap(PGConnection.class).getCopyAPI()
                    .copyIn("COPY teach.online_shoppers FROM STDIN WITH (FORMAT csv, HEADER true)", reader);
            assertThat(rows).isEqualTo(12_330);
        }
        // Model a sandbox that already existed on the previous version. Keep its data through the ACL migration.
        jdbc.execute("CREATE SCHEMA sb_u8001");
        jdbc.execute("CREATE TABLE sb_u8001.fixture (units integer)");
        jdbc.execute("INSERT INTO sb_u8001.fixture VALUES (4)");
        jdbc.execute("GRANT USAGE ON SCHEMA sb_u8001 TO aetheris_sandbox");
        jdbc.execute("GRANT ALL ON ALL TABLES IN SCHEMA sb_u8001 TO aetheris_sandbox");
        jdbc.execute("ALTER DEFAULT PRIVILEGES IN SCHEMA sb_u8001 GRANT ALL ON TABLES TO aetheris_sandbox");

        Flyway.configure().dataSource(source).schemas("learning").load().migrate();
        var settings = new LearningProperties();
        var manager = new DataSourceTransactionManager(source);
        repository = new LearningRepository(jdbc);
        sandboxes = new SandboxService(repository, jdbc, settings, manager);
        executor = new SqlSandboxExecutor(source, settings);
        submissions = new SubmissionService(repository, sandboxes, new GradingEngine(executor, settings),
                new ProgressService(repository), settings, manager);
    }

    @Test
    void gmvUnstartedLearnerHasNoWorkspaceHistory() {
        assertThat(repository.listProjects(73120L)).isNotEmpty().allMatch(project -> project.workspaceStep() == null);
    }

    private String workspaceStep(long uid) {
        return repository.listProjects(uid).stream().filter(p -> "proj-gmv".equals(p.code()))
                .findFirst().orElseThrow().workspaceStep();
    }

    @Test
    void gmvProjectPublishesOnlyValidatedOutputsAndReplaysLateCorrection() {
        var work = new GmvWorkspaceService(jdbc, executor);
        long uid = 73119L;
        String clean = """
                WITH latest AS (
                  SELECT *, row_number() OVER (PARTITION BY order_id ORDER BY updated_at DESC) AS rn FROM gmv_raw
                )
                SELECT dt, order_id, shop_id, quantity * unit_price AS amount
                  FROM latest WHERE rn=1 AND NOT is_deleted AND quantity>0
                """;
        String store = "SELECT dt,shop_id,count(*) AS order_count,sum(amount) AS gmv FROM gmv_clean GROUP BY dt,shop_id";
        String daily = "SELECT dt,sum(order_count) AS order_count,sum(gmv) AS gmv FROM gmv_store GROUP BY dt";
        assertThat(work.load(uid).raw().rows()).hasSize(6);
        assertThat(work.apply(uid, new Command("preview", "clean", clean, 0L)).run().passed()).isTrue();
        assertThat(work.load(uid).stages()).isEmpty();
        assertThatThrownBy(() -> work.apply(uid, new Command("save", "store", store, 0L)))
                .isInstanceOf(IllegalStateException.class);
        for (String invalid : new String[]{"SELECT * FROM teach.orders_raw", "DELETE FROM gmv_raw",
                "SELECT DISTINCT dt,order_id,shop_id,quantity*unit_price AS amount FROM gmv_raw WHERE NOT is_deleted AND quantity>0",
                clean.replace("AS amount", "AS wrong_name")}) {
            var failure = work.apply(uid, new Command("save", "clean", invalid, 0L));
            assertThat(failure.run().passed()).isFalse();
            assertThat(failure.revision()).isZero();
        }
        assertThat(work.apply(uid, new Command("save", "clean", clean, 0L)).stages().get("clean").result().rows()).hasSize(3);
        assertThat(workspaceStep(uid)).isEqualTo("store");
        assertThatThrownBy(() -> work.apply(uid, new Command("save", "clean", clean, 0L)))
                .isInstanceOf(IllegalStateException.class);
        work.apply(uid, new Command("save", "store", store, 1L));
        assertThat(workspaceStep(uid)).isEqualTo("daily");
        work.apply(uid, new Command("save", "daily", daily, 2L));
        assertThat(workspaceStep(uid)).isEqualTo("publish");
        var first = work.apply(uid, new Command("publish", null, null, 3L));
        assertThat(workspaceStep(uid)).isEqualTo("late");
        assertThat(first.published().result().rows().getFirst()).containsExactly("2026-08-01", "3", "534.4");
        assertThat(work.load(uid + 1).stages()).isEmpty();
        var changed = work.apply(uid, new Command("late", null, null, 4L));
        assertThat(changed.raw().rows()).hasSize(7);
        assertThat(workspaceStep(uid)).isEqualTo("clean");
        assertThat(changed.firstIssue().orders()).isEqualTo(first.stages().get("clean").result());
        assertThat(changed.published().stale()).isTrue();
        assertThat(changed.stages().values()).allMatch(GmvWorkspaceService.Artifact::stale);
        assertThatThrownBy(() -> work.apply(uid, new Command("publish", null, null, 5L)))
                .isInstanceOf(IllegalStateException.class);
        work.apply(uid, new Command("save", "clean", clean, 5L));
        work.apply(uid, new Command("save", "store", store, 6L));
        work.apply(uid, new Command("save", "daily", daily, 7L));
        var corrected = work.apply(uid, new Command("publish", null, null, 8L));
        assertThat(corrected.published().result().rows().getFirst()).containsExactly("2026-08-01", "3", "335.4");
        assertThat(workspaceStep(uid)).isEqualTo("done");
        assertThat(work.load(uid).firstIssue().daily()).isEqualTo(first.published().result());
        assertThat(work.load(uid + 1).firstIssue()).isNull();
        assertThat(workspaceStep(uid + 1)).isNull();
        var replay = work.apply(uid, new Command("replay", null, null, 9L));
        assertThat(replay.late()).isFalse();
        assertThat(replay.firstIssue()).isNull();
        assertThat(jdbc.queryForObject("SELECT to_regnamespace('sb_u73119') IS NULL", Boolean.class)).isTrue();
    }

    @Test
    void multiDayGmvSeparatesProgressAndReconcilesOnlyTheCorrectedBusinessDay() throws Exception {
        var work = new GmvWorkspaceService(jdbc, executor);
        var web = MockMvcBuilders.standaloneSetup(new GmvWorkspaceController(work))
                .setControllerAdvice(new GlobalExceptionHandler()).build();
        var scenario = Scenario.MULTI_DAY;
        long uid = 73121L;
        var learner = new CurrentUser(uid, "learner", null);
        String endpoint = "/api/learning/projects/proj-gmv/workspace/multi-day";
        String clean = """
                WITH ranked AS (
                    SELECT *, row_number() OVER (PARTITION BY order_id ORDER BY updated_at DESC, event_id DESC) AS rn
                    FROM gmv_raw
                )
                SELECT dt, order_id, shop_id, quantity * unit_price AS amount
                FROM ranked WHERE rn=1 AND NOT is_deleted AND quantity>0
                """;
        String store = "SELECT dt, shop_id, count(*) AS order_count, sum(amount) AS gmv FROM gmv_clean GROUP BY dt, shop_id";
        String daily = "SELECT dt, sum(order_count) AS order_count, sum(gmv) AS gmv FROM gmv_store GROUP BY dt ORDER BY dt DESC";
        web.perform(get(endpoint).requestAttr(CurrentUser.ATTRIBUTE, learner))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.raw.columns[7]").value("event_id"))
                .andExpect(jsonPath("$.raw.rows.length()").value(11))
                .andExpect(jsonPath("$.raw.rows[2][2]").value(nullValue()));
        for (String wrong : new String[]{clean.replace("event_id DESC", "event_id ASC"),
                clean.replace("updated_at DESC, ", ""), clean + " AND shop_id IS NOT NULL",
                clean.replace("FROM gmv_raw", "FROM gmv_raw WHERE NOT is_deleted")}) {
            var failure = work.apply(uid, scenario, new Command("save", "clean", wrong, 0L));
            assertThat(failure.run().passed()).isFalse();
            assertThat(failure.revision()).isZero();
        }
        // 只适用于可见样本的过滤必须被另一组日期拦下。
        var hardcoded = work.apply(uid, scenario, new Command("preview", "clean", clean + " AND dt <= '2026-08-02'", 0L));
        assertThat(hardcoded.run().message()).contains("换一批订单");
        assertThat(work.load(uid, scenario).stages()).isEmpty();
        web.perform(post(endpoint).requestAttr(CurrentUser.ATTRIBUTE, learner).contentType(APPLICATION_JSON)
                        .content(Json.write(new Command("save", "clean", clean, 0L))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.run.passed").value(true))
                .andExpect(jsonPath("$.stages.clean.result.rows.length()").value(6));
        assertThat(workspaceStep(uid)).isNull();
        assertThat(work.load(uid).revision()).isZero();
        assertThat(work.load(uid + 1, scenario).stages()).isEmpty();
        assertThatThrownBy(() -> work.apply(uid, scenario, new Command("save", "clean", clean, 0L)))
                .isInstanceOf(IllegalStateException.class);
        var wrongCount = work.apply(uid, scenario, new Command("save", "store", store.replace("count(*)", "count(shop_id)"), 1L));
        assertThat(wrongCount.run().passed()).isFalse();
        var stores = work.apply(uid, scenario, new Command("save", "store", store, 1L));
        assertThat(stores.stages().get("store").result().rows()).anySatisfy(row ->
                assertThat(row).containsExactly("2026-08-02", null, "2", "48.25"));
        assertThat(work.apply(uid, scenario, new Command("save", "daily",
                daily.replace("GROUP BY dt", "WHERE shop_id IS NOT NULL GROUP BY dt"), 2L)).run().passed()).isFalse();
        work.apply(uid, scenario, new Command("save", "daily", daily, 2L));
        var first = work.apply(uid, scenario, new Command("publish", null, null, 3L));
        assertThat(first.published().result().rows()).satisfiesExactly(
                row -> assertThat(row).containsExactly("2026-08-02", "3", "60.65"),
                row -> assertThat(row).containsExactly("2026-08-01", "3", "84.3"));
        var late = work.apply(uid, scenario, new Command("late", null, null, 4L));
        assertThat(late.raw().rows()).hasSize(12);
        assertThat(late.raw().rows().getFirst()).startsWith("2026-08-01", "2002", "9002");
        assertThat(late.dt()).isEqualTo("2026-08-01");
        assertThat(late.stages().values()).allMatch(GmvWorkspaceService.Artifact::stale);
        assertThatThrownBy(() -> work.apply(uid, scenario, new Command("publish", null, null, 5L)))
                .isInstanceOf(IllegalStateException.class);
        var wrongDate = work.apply(uid, scenario, new Command("save", "clean",
                clean.replace("SELECT dt,", "SELECT updated_at::date AS dt,"), 5L));
        assertThat(wrongDate.run().passed()).isFalse();
        assertThat(wrongDate.revision()).isEqualTo(5L);
        assertThat(wrongDate.firstIssue().daily()).isEqualTo(first.published().result());
        work.apply(uid, scenario, new Command("save", "clean", clean, 5L));
        work.apply(uid, scenario, new Command("save", "store", store, 6L));
        work.apply(uid, scenario, new Command("save", "daily", daily, 7L));
        var corrected = work.apply(uid, scenario, new Command("publish", null, null, 8L));
        assertThat(corrected.published().result().rows()).satisfiesExactly(
                row -> assertThat(row).containsExactly("2026-08-02", "3", "60.65"),
                row -> assertThat(row).containsExactly("2026-08-01", "3", "113.8"));
        assertThat(corrected.firstIssue().daily()).isEqualTo(first.published().result());
        var replay = work.apply(uid, scenario, new Command("replay", null, null, 9L));
        assertThat(replay.firstIssue()).isNull();
        assertThat(replay.raw().rows()).hasSize(11);
        assertThat(work.load(uid).raw().rows()).hasSize(6);
        assertThat(workspaceStep(uid)).isNull();
        assertThat(jdbc.queryForObject("SELECT to_regnamespace('sb_u73121') IS NULL", Boolean.class)).isTrue();
    }

    @Test
    void upgradePreservesExistingDataAndRemovesPersistentGrants() {
        assertThat(jdbc.queryForObject("SELECT units FROM sb_u8001.fixture", Integer.class)).isEqualTo(4);
        assertThat(jdbc.queryForObject("SELECT has_schema_privilege('aetheris_sandbox', 'sb_u8001', 'USAGE')", Boolean.class)).isFalse();
        assertThat(jdbc.queryForObject("SELECT has_table_privilege('aetheris_sandbox', 'sb_u8001.fixture', 'SELECT')", Boolean.class)).isFalse();
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM pg_catalog.pg_default_acl d
                CROSS JOIN LATERAL pg_catalog.aclexplode(d.defaclacl) a
                WHERE d.defaclnamespace = 'sb_u8001'::regnamespace
                  AND a.grantee = 'aetheris_sandbox'::regrole
                """, Integer.class)).isZero();
    }

    @Test
    void concurrentConnectionsOnlySeeTheirOwnTransactionGrants() throws SQLException {
        sandboxes.ensure(SECOND, "sandbox-fixture", "de-l1-01", "light");
        try (Connection first = source.getConnection(); Connection second = source.getConnection()) {
            first.setAutoCommit(false);
            second.setAutoCommit(false);
            try (var firstScope = first.createStatement(); var secondScope = second.createStatement()) {
                firstScope.execute("GRANT USAGE ON SCHEMA sb_u8001 TO aetheris_sandbox");
                secondScope.execute("GRANT USAGE ON SCHEMA sb_u8002 TO aetheris_sandbox");
                assertThat(schemaAccess(first, "sb_u8001")).isTrue();
                assertThat(schemaAccess(first, "sb_u8002")).isFalse();
                assertThat(schemaAccess(second, "sb_u8002")).isTrue();
                assertThat(schemaAccess(second, "sb_u8001")).isFalse();
            } finally {
                first.rollback();
                second.rollback();
            }
            assertThat(schemaAccess(first, "sb_u8001")).isFalse();
            assertThat(schemaAccess(second, "sb_u8002")).isFalse();
        }
    }

    @Test
    void writeCanBeGradedAndLeavesTheStartingStateIntact() {
        var after = executor.executeWriteExercise("sb_u8001", "UPDATE fixture SET units = units + 1",
                "SELECT units FROM fixture", 3000, "fixture");
        assertThat(after.rows().getFirst()).containsExactly("5");
        assertThat(executor.execute("sb_u8001", "SELECT units FROM fixture").rows().getFirst()).containsExactly("4");
        assertThat(jdbc.queryForObject("SELECT has_table_privilege('aetheris_sandbox', 'sb_u8001.fixture', 'UPDATE')", Boolean.class)).isFalse();
    }

    @Test
    void paymentSuccessLabGradesBothGrainsAndPreservesTheExistingSandbox() {
        long learnerUid = 8_001L;
        String code = "da-l1-04";
        var lab = repository.findLab(code).orElseThrow();

        var correct = submissions.submit(learnerUid, "sandbox-fixture", code, lab.expectedSql(), null);
        assertThat(correct.passed()).isTrue();
        assertThat(correct.result().sampleRows()).satisfiesExactly(
                row -> assertThat(row).containsExactly("2026-08-05", "3", "1", "33.33", "2", "1", "50"),
                row -> assertThat(row).containsExactly("2026-08-06", "5", "3", "60", "2", "1", "50"),
                row -> assertThat(row).containsExactly("2026-08-07", "1", "0", "0", "0", "0", null));
        assertThat(jdbc.queryForObject("SELECT units FROM sb_u8001.fixture", Integer.class)).isEqualTo(4);

        String wrongDenominator = lab.expectedSql()
                .replace("NULLIF(order_count, 0)", "GREATEST(order_count, 1)");
        var wrong = submissions.submit(learnerUid, "sandbox-fixture", code, wrongDenominator, null);
        assertThat(wrong.passed()).isFalse();
        assertThat(wrong.result().sampleRows()).hasSize(3);
    }

    @Test
    void repeatPurchaseCountsDistinctOrdersForRegisteredBuyers() {
        long learnerUid = 8_008L;
        String code = "da-l3-01";
        var lab = repository.findLab(code).orElseThrow();

        var original = submissions.submit(learnerUid, "repurchase-fixture", code, lab.expectedSql(), null);
        assertThat(original.passed()).isTrue();
        assertThat(original.result().sampleRows()).singleElement().satisfies(
                row -> assertThat(row.subList(0, 2)).containsExactly("单次", "22"));

        // Buyer 501 already has two snapshots of order 1001. Add a different order in this learner's fixture.
        jdbc.update("""
                INSERT INTO sb_u8008.orders_raw (
                    order_id, user_id, sku_id, category, quantity, unit_price, order_status,
                    is_deleted, created_at, updated_at, dt, shop_id
                )
                SELECT 9901, user_id, sku_id, category, 1, 100, order_status, false,
                       created_at, updated_at, dt, shop_id
                FROM sb_u8008.orders_raw
                WHERE order_id = 1001
                ORDER BY updated_at DESC
                LIMIT 1
                """);
        var withRepeatOrder = submissions.submit(learnerUid, "repurchase-fixture", code, lab.expectedSql(), null);
        assertThat(withRepeatOrder.passed()).isTrue();
        assertThat(withRepeatOrder.result().sampleRows()).hasSize(2)
                .anySatisfy(row -> assertThat(row).containsExactly("复购", "1", "498"))
                .anySatisfy(row -> assertThat(row.subList(0, 2)).containsExactly("单次", "21"));
    }

    @Test
    void stableDedupUsesSourceSequenceOnlyWhenTimestampsTie() {
        long learnerUid = 8_003L;
        String code = "de-l2-09";
        var lab = repository.findLab(code).orElseThrow();

        var correct = submissions.submit(learnerUid, "sandbox-fixture", code, lab.expectedSql(), null);
        assertThat(correct.passed()).isTrue();
        assertThat(correct.result().sampleRows()).satisfiesExactly(
                row -> assertThat(row).containsExactly("1001", "2026-08-05T10:00", "2", "120"),
                row -> assertThat(row).containsExactly("1002", "2026-08-05T11:00", "3", "80"),
                row -> assertThat(row).containsExactly("1003", "2026-08-05T08:00", "1", "60"));

        String arrivalOrder = lab.expectedSql().replace("updated_at DESC, source_seq DESC",
                "updated_at DESC, event_id");
        var wrong = submissions.submit(learnerUid, "sandbox-fixture", code, arrivalOrder, null);
        assertThat(wrong.passed()).isFalse();
        assertThat(wrong.result().sampleRows().getFirst()).containsExactly("1001", "2026-08-05T10:00", "1", "100");
    }

    @Test
    void reconciliationGradesMultipleExceptionsAndRejectsFanOut() {
        long learnerUid = 8_004L;
        String code = "dg-l1-04";
        var lab = repository.findLab(code).orElseThrow();

        var correct = submissions.submit(learnerUid, "sandbox-fixture", code, lab.expectedSql(), null);
        assertThat(correct.passed()).isTrue();
        assertThat(correct.result().sampleRows()).satisfiesExactly(
                row -> assertThat(row).containsExactly("2002", "PAYMENT_MISMATCH", "120", "100", "15"),
                row -> assertThat(row).containsExactly("2003", "EXCESS_REFUND", "70", "70", "80"),
                row -> assertThat(row).containsExactly("2004", "PAYMENT_MISMATCH", "50", "0", "0"),
                row -> assertThat(row).containsExactly("2005", "EXCESS_REFUND", "90", "30", "40"),
                row -> assertThat(row).containsExactly("2005", "PAYMENT_MISMATCH", "90", "30", "40"),
                row -> assertThat(row).containsExactly("2006", "ORPHAN_PAYMENT", null, "45", "0"),
                row -> assertThat(row).containsExactly("2008", "EXCESS_REFUND", null, "0", "5"));

        String aggregateAfterJoin = """
                WITH order_keys AS (
                    SELECT order_id FROM recon_orders
                    UNION SELECT order_id FROM recon_payments WHERE posted
                    UNION SELECT order_id FROM recon_refunds WHERE posted
                ), balances AS (
                    SELECT k.order_id, o.order_amount,
                           COALESCE(SUM(p.amount), 0) AS paid_amount,
                           COALESCE(SUM(r.amount), 0) AS refund_amount
                    FROM order_keys k
                    LEFT JOIN recon_orders o ON o.order_id = k.order_id
                    LEFT JOIN recon_payments p ON p.order_id = k.order_id AND p.posted
                    LEFT JOIN recon_refunds r ON r.order_id = k.order_id AND r.posted
                    GROUP BY k.order_id, o.order_amount
                )
                SELECT order_id, 'ORPHAN_PAYMENT' AS issue_code, order_amount, paid_amount, refund_amount
                FROM balances
                WHERE order_amount IS NULL AND paid_amount > 0
                UNION ALL
                SELECT order_id, 'PAYMENT_MISMATCH', order_amount, paid_amount, refund_amount
                FROM balances
                WHERE order_amount IS NOT NULL AND order_amount <> paid_amount
                UNION ALL
                SELECT order_id, 'EXCESS_REFUND', order_amount, paid_amount, refund_amount
                FROM balances
                WHERE refund_amount > paid_amount
                ORDER BY order_id, issue_code
                """;
        var wrong = submissions.submit(learnerUid, "sandbox-fixture", code, aggregateAfterJoin, null);
        assertThat(wrong.passed()).isFalse();
        assertThat(wrong.result().sampleRows().getFirst()).containsExactly("2001", "PAYMENT_MISMATCH", "100", "200", "60");
    }

    @Test
    void streamingWindowsCompareFirstDeliveryAgainstInclusiveCutoff() {
        long learnerUid = 8_005L;
        String code = "ops-l3-05";
        var lab = repository.findLab(code).orElseThrow();

        var correct = submissions.submit(learnerUid, "sandbox-fixture", code, lab.expectedSql(), null);
        assertThat(correct.passed()).isTrue();
        assertThat(correct.result().sampleRows()).satisfiesExactly(
                row -> assertThat(row).containsExactly("2026-08-05T10:00", "165", "225", "60"),
                row -> assertThat(row).containsExactly("2026-08-05T10:05", "100", "120", "20"),
                row -> assertThat(row).containsExactly("2026-08-05T10:10", "0", "80", "80"));

        String excludedBoundary = lab.expectedSql().replace("arrived_at <=", "arrived_at <");
        var wrongBoundary = submissions.submit(learnerUid, "sandbox-fixture", code, excludedBoundary, null);
        assertThat(wrongBoundary.passed()).isFalse();
        assertThat(wrongBoundary.result().sampleRows().getFirst())
                .containsExactly("2026-08-05T10:00", "140", "225", "85");

        String usedReplayArrival = lab.expectedSql().replace("MIN(delivery_id)", "MAX(delivery_id)");
        var wrongArrival = submissions.submit(learnerUid, "sandbox-fixture", code, usedReplayArrival, null);
        assertThat(wrongArrival.passed()).isFalse();
        assertThat(wrongArrival.result().sampleRows()).satisfiesExactly(
                row -> assertThat(row).containsExactly("2026-08-05T10:00", "140", "225", "85"),
                row -> assertThat(row).containsExactly("2026-08-05T10:05", "70", "120", "50"),
                row -> assertThat(row).containsExactly("2026-08-05T10:10", "0", "80", "80"));
    }

    @Test
    void checkpointRecoverySeparatesNewEventsAndBothReplayKinds() {
        long learnerUid = 8_006L;
        String code = "ops-l3-06";
        var lab = repository.findLab(code).orElseThrow();

        var correct = submissions.submit(learnerUid, "sandbox-fixture", code, lab.expectedSql(), null);
        assertThat(correct.passed()).isTrue();
        assertThat(correct.result().sampleRows()).satisfiesExactly(
                row -> assertThat(row).containsExactly("6", "PAY-105", "NEW_EVENT"),
                row -> assertThat(row).containsExactly("7", "PAY-103", "SEEN_BEFORE_CHECKPOINT"),
                row -> assertThat(row).containsExactly("8", "PAY-106", "NEW_EVENT"),
                row -> assertThat(row).containsExactly("9", "PAY-105", "DUPLICATE_AFTER_RESTART"),
                row -> assertThat(row).containsExactly("10", "PAY-107", "NEW_EVENT"),
                row -> assertThat(row).containsExactly("11", "PAY-106", "DUPLICATE_AFTER_RESTART"),
                row -> assertThat(row).containsExactly("12", "PAY-108", "NEW_EVENT"),
                row -> assertThat(row).containsExactly("13", "PAY-108", "DUPLICATE_AFTER_RESTART"),
                row -> assertThat(row).containsExactly("14", "PAY-104", "SEEN_BEFORE_CHECKPOINT"));

        String excludedCheckpoint = lab.expectedSql().replace("first_delivery_id <= 5", "first_delivery_id < 5");
        var wrong = submissions.submit(learnerUid, "sandbox-fixture", code, excludedCheckpoint, null);
        assertThat(wrong.passed()).isFalse();
        assertThat(wrong.result().sampleRows().getLast())
                .containsExactly("14", "PAY-104", "DUPLICATE_AFTER_RESTART");
    }

    @Test
    void courseExamplesRunOnInlineRowsOnlyAndDoNotRequireAStudentSandbox() throws Exception {
        var web = MockMvcBuilders.standaloneSetup(new CourseExampleController(executor))
                .setControllerAdvice(new GlobalExceptionHandler()).build();
        var learner = new CurrentUser(7_991L, "learner", null);
        String endpoint = "/api/learning/course-examples/preview";
        web.perform(post(endpoint).requestAttr(CurrentUser.ATTRIBUTE, learner)
                        .contentType(APPLICATION_JSON)
                        .content("{\"sql\":\"WITH tickets(id, amt) AS (VALUES (1,10),(2,35)) SELECT sum(amt) AS total FROM tickets\"}"))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.columns[0]").value("total"))
                .andExpect(jsonPath("$.rows[0][0]").value("45"))
                .andExpect(jsonPath("$.truncated").value(false));
        for (String sql : new String[]{"SELECT count(*) FROM teach.online_shoppers",
                "SELECT 10; SELECT 20", "DELETE FROM tickets", "SELECT missing FROM tickets"}) {
            web.perform(post(endpoint).requestAttr(CurrentUser.ATTRIBUTE, learner)
                            .contentType(APPLICATION_JSON).content("{\"sql\":\"" + sql + "\"}"))
                    .andExpect(status().isBadRequest());
        }
        assertThat(executor.previewExample("WITH n(x) AS (VALUES (1),(2),(3),(4)) " +
                "SELECT a.x FROM n a CROSS JOIN n b CROSS JOIN n c").truncated()).isTrue();
        assertThat(jdbc.queryForObject("SELECT to_regnamespace('sb_u7991') IS NULL", Boolean.class)).isTrue();
    }

    @Test
    void textbookProgressPreservesFlagsAndIsolatesLearnersByUid() throws Exception {
        String endpoint = "/api/learning/course-progress";
        var web = MockMvcBuilders.standaloneSetup(new CourseProgressController(new CourseProgressRepository(jdbc)))
                .setControllerAdvice(new GlobalExceptionHandler()).build();
        var learner = new CurrentUser(8_007L, "learner", null);
        var peer = new CurrentUser(8_008L, "learner", null);

        web.perform(get(endpoint).requestAttr(CurrentUser.ATTRIBUTE, learner))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.lastLessonId").value(nullValue()))
                .andExpect(jsonPath("$.lessons").isEmpty());

        web.perform(put(endpoint + "/{lessonId}", "realtime").requestAttr(CurrentUser.ATTRIBUTE, learner)
                        .contentType(APPLICATION_JSON).content("{\"action\":\"read\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.lastLessonId").value(nullValue()))
                .andExpect(jsonPath("$.lessons[0].read").value(true))
                .andExpect(jsonPath("$.lessons[0].selfCheckPassed").value(false));

        for (var action : new String[]{"visit", "pass-check", "pass-check", "visit"}) {
            web.perform(put(endpoint + "/{lessonId}", "realtime").requestAttr(CurrentUser.ATTRIBUTE, learner)
                            .contentType(APPLICATION_JSON).content("{\"action\":\"" + action + "\"}"))
                    .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"))
                    .andExpect(jsonPath("$.lastLessonId").value("realtime"))
                    .andExpect(jsonPath("$.lessons.length()").value(1))
                    .andExpect(jsonPath("$.lessons[0].lessonId").value("realtime"))
                    .andExpect(jsonPath("$.lessons[0].read").value(true));
        }

        web.perform(put(endpoint + "/{lessonId}", "warehouse").requestAttr(CurrentUser.ATTRIBUTE, learner)
                        .contentType(APPLICATION_JSON).content("{\"action\":\"visit\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.lastLessonId").value("warehouse"));
        web.perform(put(endpoint + "/{lessonId}", "sql").requestAttr(CurrentUser.ATTRIBUTE, learner)
                        .contentType(APPLICATION_JSON).content("{\"action\":\"pass-check\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.lastLessonId").value("warehouse"))
                .andExpect(jsonPath("$.lessons[1].lessonId").value("sql"))
                .andExpect(jsonPath("$.lessons[1].read").value(false))
                .andExpect(jsonPath("$.lessons[1].selfCheckPassed").value(true));
        web.perform(put(endpoint + "/{lessonId}", "realtime").requestAttr(CurrentUser.ATTRIBUTE, learner)
                        .contentType(APPLICATION_JSON).content("{\"action\":\"read\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.lastLessonId").value("warehouse"))
                .andExpect(jsonPath("$.lessons[0].selfCheckPassed").value(true));

        web.perform(get(endpoint).requestAttr(CurrentUser.ATTRIBUTE, peer))
                .andExpect(status().isOk()).andExpect(jsonPath("$.lastLessonId").value(nullValue()))
                .andExpect(jsonPath("$.lessons").isEmpty());
        web.perform(put(endpoint + "/{lessonId}", "realtime").requestAttr(CurrentUser.ATTRIBUTE, peer)
                        .contentType(APPLICATION_JSON).content("{\"action\":\"visit\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.lastLessonId").value("realtime"))
                .andExpect(jsonPath("$.lessons[0].read").value(false))
                .andExpect(jsonPath("$.lessons[0].selfCheckPassed").value(false));
        web.perform(get(endpoint).requestAttr(CurrentUser.ATTRIBUTE, learner))
                .andExpect(status().isOk()).andExpect(jsonPath("$.lastLessonId").value("warehouse"))
                .andExpect(jsonPath("$.lessons[0].selfCheckPassed").value(true));
    }

    @Test
    void textbookProgressRejectsUnknownLessonsAndActionsBeforePersisting() throws Exception {
        String endpoint = "/api/learning/course-progress";
        var web = MockMvcBuilders.standaloneSetup(new CourseProgressController(new CourseProgressRepository(jdbc)))
                .setControllerAdvice(new GlobalExceptionHandler()).build();
        var learner = new CurrentUser(8_009L, "learner", null);

        web.perform(put(endpoint + "/{lessonId}", "unpublished-lesson").requestAttr(CurrentUser.ATTRIBUTE, learner)
                        .contentType(APPLICATION_JSON).content("{\"action\":\"visit\"}"))
                .andExpect(status().isBadRequest());
        web.perform(put(endpoint + "/{lessonId}", "sql").requestAttr(CurrentUser.ATTRIBUTE, learner)
                        .contentType(APPLICATION_JSON).content("{\"action\":\"reset\"}"))
                .andExpect(status().isBadRequest());
        web.perform(put(endpoint + "/{lessonId}", "sql").requestAttr(CurrentUser.ATTRIBUTE, learner)
                        .contentType(APPLICATION_JSON).content("{}"))
                .andExpect(status().isBadRequest());
        web.perform(get(endpoint).requestAttr(CurrentUser.ATTRIBUTE, learner))
                .andExpect(status().isOk()).andExpect(jsonPath("$.lessons").isEmpty());
    }

    @Test
    void publishedCurriculumStillGradesOnPostgres() {
        var labs = jdbc.queryForList("""
                SELECT l.code FROM learning.lab l
                JOIN learning.course_module m ON m.code = l.module_code
                JOIN learning.course c ON c.code = m.course_code
                JOIN learning.learning_path p ON p.code = c.path_code
                WHERE l.status = 'published' AND p.status = 'published'
                ORDER BY l.code
                """, String.class);
        assertThat(labs).hasSizeGreaterThanOrEqualTo(48);
        for (String code : labs) {
            var lab = repository.findLab(code).orElseThrow();
            try {
                var result = submissions.submit(SECOND, "sandbox-fixture", code, lab.expectedSql(), null);
                assertThat(result.passed()).as("course %s: %s", code, result.result().summary()).isTrue();
            } catch (IllegalStateException failure) {
                throw new AssertionError("Course " + code + " could not be graded: " + failure.getMessage());
            }
        }
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM learning.execution_evidence e
                JOIN learning.submission s ON s.id = e.submission_id
                WHERE s.learner_uid = ? AND s.status = 'graded' AND s.passed
                """, Integer.class, SECOND)).isEqualTo(labs.size());
        System.out.println("Published curriculum on PostgreSQL: " + labs.size());
    }

    private static boolean schemaAccess(Connection connection, String schema) throws SQLException {
        try (var statement = connection.prepareStatement(
                "SELECT has_schema_privilege('aetheris_sandbox', ?, 'USAGE')")) {
            statement.setString(1, schema);
            try (var rows = statement.executeQuery()) {
                rows.next();
                return rows.getBoolean(1);
            }
        }
    }
}
