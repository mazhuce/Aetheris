package com.aetheris.metadata.service;

import com.aetheris.metadata.entity.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.jdbc.core.JdbcTemplate;
import java.util.List;
import java.util.function.Consumer;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class SemanticDomainUpdateLockTest {
    @ParameterizedTest @ValueSource(strings = {"model", "metric", "dimension"})
    void locksBeforeAuthorizationAndPreservesOmittedDomain(String type) {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        Runnable authorized = mock(Runnable.class), persisted = mock(Runnable.class);
        String table = switch(type) { case "model" -> "logical_model"; case "metric" -> "metric_definition"; default -> "semantic_dimension"; };
        String sql = "SELECT id FROM metadata." + table + " WHERE id = ? FOR UPDATE";
        when(jdbc.queryForList(sql, Long.class, 7L)).thenReturn(List.of(7L));
        Runnable update = fixture(type, jdbc, authorized, persisted, false);
        update.run();
        var order = inOrder(jdbc, authorized, persisted);
        order.verify(jdbc).queryForList(sql, Long.class, 7L);
        order.verify(authorized).run();
        order.verify(persisted).run();
    }

    @ParameterizedTest @ValueSource(strings = {"model", "metric", "dimension"})
    void deniedAuthorizationNeverReachesPersistence(String type) {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForList(anyString(), eq(Long.class), eq(7L))).thenReturn(List.of(7L));
        Runnable authorized = mock(Runnable.class), persisted = mock(Runnable.class);
        Runnable update = fixture(type, jdbc, authorized, persisted, true);
        assertThatThrownBy(update::run).isInstanceOf(SecurityException.class);
        verifyNoInteractions(persisted);
    }

    private Runnable fixture(String type, JdbcTemplate jdbc, Runnable authorized, Runnable persisted, boolean deny) {
        if ("model".equals(type)) {
            var service = spy(new LogicalModelService(null, null, null, new ObjectMapper(), jdbc));
            var existing = new LogicalModel(); existing.setBusinessDomainId(1L);
            var input = new LogicalModel();
            doReturn(existing).when(service).require(7L);
            doAnswer(call -> { persisted.run(); return input; }).when(service).update(7L, input);
            return () -> service.updateAuthorized(7L, input, current -> {
                assertThat(current).isSameAs(existing);
                assertThat(input.getBusinessDomainId()).isEqualTo(1L);
                authorized.run();
                if (deny) throw new SecurityException("denied");
            });
        }
        if ("metric".equals(type)) {
            var service = spy(new MetricDefinitionService(null, null, null, null, jdbc, new ObjectMapper()));
            var existing = new MetricDefinition(); existing.setBusinessDomainId(1L);
            var input = new MetricDefinition();
            doReturn(existing).when(service).require(7L);
            doAnswer(call -> { persisted.run(); return input; }).when(service).update(7L, input);
            return () -> service.updateAuthorized(7L, input, current -> {
                assertThat(current).isSameAs(existing);
                assertThat(input.getBusinessDomainId()).isEqualTo(1L);
                authorized.run();
                if (deny) throw new SecurityException("denied");
            });
        }
        if ("dimension".equals(type)) {
            var service = spy(new SemanticDimensionService(null, null, null, null, null, jdbc, new ObjectMapper()));
            var existing = new SemanticDimension(); existing.setBusinessDomainId(1L);
            var input = new SemanticDimension();
            doReturn(existing).when(service).require(7L);
            doAnswer(call -> { persisted.run(); return input; }).when(service).update(7L, input);
            return () -> service.updateAuthorized(7L, input, current -> {
                assertThat(current).isSameAs(existing);
                assertThat(input.getBusinessDomainId()).isEqualTo(1L);
                authorized.run();
                if (deny) throw new SecurityException("denied");
            });
        }
        throw new IllegalArgumentException(type);
    }
}