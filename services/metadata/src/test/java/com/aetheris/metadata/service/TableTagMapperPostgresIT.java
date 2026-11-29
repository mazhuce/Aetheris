package com.aetheris.metadata.service;

import com.aetheris.metadata.mapper.TableTagMapper;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.session.SqlSessionFactoryBuilder;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.init.ScriptUtils;

import static org.assertj.core.api.Assertions.assertThat;

@EnabledIfEnvironmentVariable(named = "AETHERIS_SANDBOX_TEST_JDBC",
        matches = "^jdbc:postgresql://127\\.0\\.0\\.1:[0-9]+/aetheris_sandbox_iteration$")
class TableTagMapperPostgresIT {
    @Test
    void repeatingAnExistingTagKeepsItsIdCreatorAndTimestamp() throws Exception {
        var dataSource = new DriverManagerDataSource(System.getenv("AETHERIS_SANDBOX_TEST_JDBC"), "sandbox_fixture",
                System.getenv().getOrDefault("AETHERIS_SANDBOX_TEST_PASSWORD", ""));
        try (var connection = dataSource.getConnection(); var setup = connection.createStatement()) {
            setup.execute("CREATE SCHEMA metadata");
            connection.setSchema("metadata");
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migration/V11__table_tag.sql"));
        }
        var config = new Configuration(new Environment("tag-fixture", new JdbcTransactionFactory(), dataSource));
        config.setMapUnderscoreToCamelCase(true);
        config.addMapper(TableTagMapper.class);
        var factory = new SqlSessionFactoryBuilder().build(config);

        try (var first = factory.openSession(true); var second = factory.openSession(true)) {
            var created = new TableTagService(first.getMapper(TableTagMapper.class)).add(1L, "sample", "author");
            var repeated = new TableTagService(second.getMapper(TableTagMapper.class)).add(1L, "sample", "editor");
            assertThat(created.getId()).isPositive();
            assertThat(created.getCreatedAt()).isNotNull();
            assertThat(repeated.getMetadataTableId()).isEqualTo(1L);
            assertThat(repeated.getId()).isEqualTo(created.getId());
            assertThat(repeated.getCreatedBy()).isEqualTo("author");
            assertThat(repeated.getCreatedAt()).isEqualTo(created.getCreatedAt());
        }
    }
}
