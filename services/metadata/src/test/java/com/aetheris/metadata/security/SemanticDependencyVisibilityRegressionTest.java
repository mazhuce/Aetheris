package com.aetheris.metadata.security;

import com.aetheris.metadata.controller.SemanticDependencyController;
import com.aetheris.metadata.service.SemanticDependencyService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.mock.web.MockHttpServletRequest;

import java.util.*;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class SemanticDependencyVisibilityRegressionTest {
    private JdbcTemplate jdbc;
    private MetadataSecurity security;
    private SemanticDependencyService service;

    @BeforeEach
    void setup() {
        jdbc = new JdbcTemplate(new DriverManagerDataSource("jdbc:h2:mem:graph_" + UUID.randomUUID()
                + ";MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1", "sa", ""));
        jdbc.execute("CREATE SCHEMA metadata");
        jdbc.execute("CREATE TABLE metadata.business_domain(id BIGINT PRIMARY KEY, domain_code VARCHAR)");
        jdbc.execute("CREATE TABLE metadata.metadata_table(id BIGINT PRIMARY KEY, schema_name VARCHAR, table_name VARCHAR, business_domain_id BIGINT, status VARCHAR)");
        jdbc.execute("CREATE TABLE metadata.metric_definition(id BIGINT PRIMARY KEY, metric_code VARCHAR, source_table_id BIGINT, logical_model_id BIGINT, business_domain_id BIGINT, status VARCHAR)");
        jdbc.execute("CREATE TABLE metadata.semantic_dimension(id BIGINT PRIMARY KEY, dimension_code VARCHAR, metadata_table_id BIGINT, business_domain_id BIGINT, status VARCHAR)");
        jdbc.execute("CREATE TABLE metadata.logical_model(id BIGINT PRIMARY KEY, model_code VARCHAR, entities_json VARCHAR, business_domain_id BIGINT, status VARCHAR)");
        jdbc.update("INSERT INTO metadata.business_domain VALUES (1, 'SALES'), (2, 'OPS')");
        jdbc.update("INSERT INTO metadata.metadata_table VALUES (1, 'sales', 'orders', 1, 'active'), (2, 'ops', 'events', 2, 'active'), (3, 'sales', 'old', 1, 'stale')");
        jdbc.update("INSERT INTO metadata.metric_definition VALUES (10, 'sales_total', 1, 20, 1, 'published'), (11, 'ops_total', 2, NULL, 2, 'published')");
        jdbc.update("INSERT INTO metadata.semantic_dimension VALUES (30, 'region', 1, 1, 'published'), (31, 'event', 2, 2, 'published')");
        jdbc.update("INSERT INTO metadata.logical_model VALUES (20, 'sales_model', ?, 1, 'published'), (21, 'ops_model', ?, 2, 'published')",
                "{\"entities\":[{\"tableId\":1},{\"tableId\":2},{\"tableId\":3},{\"tableId\":999}]}", "{\"entities\":[{\"tableId\":2}]}");
        security = mock(MetadataSecurity.class);
        service = new SemanticDependencyService(jdbc, new ObjectMapper(), security);
    }

    @Test
    void filtersEveryResourceTypeUsingPersistedDomainsAndRemovesHiddenOrMissingEndpoints() {
        when(security.allowedIdsStrict(eq("learner"), anyString(), eq("view"), anyMap())).thenAnswer(call -> {
            Map<Long, Map<String, String>> contexts = call.getArgument(3);
            Set<Long> allowed = new HashSet<>();
            contexts.forEach((id, context) -> {
                assertThat(context).containsEntry("domainCode", "1".equals(context.get("domainId")) ? "SALES" : "OPS");
                if ("1".equals(context.get("domainId"))) allowed.add(id);
            });
            return allowed;
        });

        var graph = service.graph("learner");
        assertThat(nodes(graph)).extracting(node -> node.get("id"))
                .containsExactlyInAnyOrder("table:1", "metric:10", "dimension:30", "model:20");
        assertThat(edges(graph)).containsExactlyInAnyOrder(
                Map.of("from", "metric:10", "to", "table:1", "relation", "source_table"),
                Map.of("from", "metric:10", "to", "model:20", "relation", "logical_model"),
                Map.of("from", "dimension:30", "to", "table:1", "relation", "metadata_table"),
                Map.of("from", "model:20", "to", "table:1", "relation", "entity_table"));
        for (String type : List.of("table", "metric", "dimension", "model"))
            verify(security).allowedIdsStrict(eq("learner"), eq(type), eq("view"), anyMap());
    }

    @Test
    void preservesResourceScopedGrantsWithoutRequiringGlobalGraphAccess() {
        when(security.allowedIdsStrict(eq("learner"), anyString(), eq("view"), anyMap())).thenAnswer(call -> {
            Map<Long, Map<String, String>> contexts = call.getArgument(3);
            Set<Long> granted = switch ((String) call.getArgument(1)) {
                case "table" -> Set.of(2L);
                case "metric" -> Set.of(10L, 11L);
                default -> Set.of();
            };
            return contexts.keySet().stream().filter(granted::contains).collect(java.util.stream.Collectors.toSet());
        });
        var graph = service.graph("learner");
        assertThat(nodes(graph)).extracting(node -> node.get("id"))
                .containsExactlyInAnyOrder("table:2", "metric:10", "metric:11");
        assertThat(edges(graph)).containsExactly(
                Map.of("from", "metric:11", "to", "table:2", "relation", "source_table"));
    }

    @Test
    void keepsAuthorizationBatchesBoundedAndPassesNoInventedDomainForUnassignedRows() {
        jdbc.batchUpdate("INSERT INTO metadata.metadata_table VALUES (?, NULL, 'unassigned', NULL, 'active')",
                java.util.stream.LongStream.rangeClosed(100, 1100).mapToObj(id -> new Object[]{id}).toList());
        List<Integer> sizes = new ArrayList<>();
        when(security.allowedIdsStrict(eq("learner"), anyString(), eq("view"), anyMap())).thenAnswer(call -> {
            Map<Long, Map<String, String>> contexts = call.getArgument(3);
            assertThat(contexts).hasSizeLessThanOrEqualTo(500);
            if ("table".equals(call.getArgument(1))) sizes.add(contexts.size());
            contexts.forEach((id, context) -> { if (id >= 100) assertThat(context).isEmpty(); });
            return contexts.keySet();
        });
        service.graph("learner");
        assertThat(sizes).containsExactly(500, 500, 3);
    }

    @Test
    void unavailableAuthorizationCannotReturnAPartialGraph() {
        when(security.allowedIdsStrict(eq("learner"), eq("table"), eq("view"), anyMap()))
                .thenAnswer(call -> ((Map<Long, ?>) call.getArgument(3)).keySet());
        when(security.allowedIdsStrict(eq("learner"), eq("metric"), eq("view"), anyMap()))
                .thenThrow(new MetadataSecurity.PermissionServiceUnavailableException("unavailable"));
        assertThatThrownBy(() -> service.graph("learner"))
                .isInstanceOf(MetadataSecurity.PermissionServiceUnavailableException.class);
    }

    @Test
    void controllerUsesOnlyTheRequiredIdentity() {
        var request = new MockHttpServletRequest();
        var graphService = mock(SemanticDependencyService.class);
        when(security.requireIdentity(request)).thenReturn(new AetherisIdentity(17L, "learner"));
        when(graphService.graph("learner")).thenReturn(Map.of("nodes", List.of(), "edges", List.of()));
        new SemanticDependencyController(graphService, security).graph(request);
        verify(graphService).graph("learner");

        when(security.requireIdentity(request)).thenThrow(new MetadataSecurity.UnauthorizedException("missing"));
        clearInvocations(graphService);
        assertThatThrownBy(() -> new SemanticDependencyController(graphService, security).graph(request))
                .isInstanceOf(MetadataSecurity.UnauthorizedException.class);
        verifyNoInteractions(graphService);
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> nodes(Map<String, Object> graph) { return (List<Map<String, Object>>) graph.get("nodes"); }
    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> edges(Map<String, Object> graph) { return (List<Map<String, Object>>) graph.get("edges"); }
}
