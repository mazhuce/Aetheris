package com.aetheris.learning.sandbox;

import com.aetheris.learning.config.LearningProperties;
import com.aetheris.learning.grading.GradingEngine;
import com.aetheris.learning.grading.SqlSandboxExecutor;
import com.aetheris.learning.repository.LearningRepository;
import com.aetheris.learning.service.ProgressService;
import com.aetheris.learning.service.SubmissionService;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.postgresql.PGConnection;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.SQLException;

import static org.assertj.core.api.Assertions.assertThat;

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
