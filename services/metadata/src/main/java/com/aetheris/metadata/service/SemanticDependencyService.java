package com.aetheris.metadata.service;

import com.aetheris.metadata.security.MetadataSecurity;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import java.util.*;

@Service
public class SemanticDependencyService {
    private static final int AUTH_BATCH_SIZE = 500;
    private final JdbcTemplate jdbc;
    private final ObjectMapper objectMapper;
    private final MetadataSecurity security;

    public SemanticDependencyService(JdbcTemplate jdbc, ObjectMapper objectMapper, MetadataSecurity security) {
        this.jdbc = jdbc;
        this.objectMapper = objectMapper;
        this.security = security;
    }

    public Map<String, Object> graph(String username) {
        List<Map<String, Object>> nodes = new ArrayList<>(), edges = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (var row : visible(username, "table", "metadata_table", "r.schema_name, r.table_name", "r.status <> 'stale'", 5000)) {
            String schema = text(row, "schema_name");
            node(nodes, seen, "table:" + id(row), "table",
                    (schema == null || schema.isBlank() ? "" : schema + ".") + text(row, "table_name"));
        }
        for (var row : visible(username, "metric", "metric_definition", "r.metric_code, r.source_table_id, r.logical_model_id", "r.status <> 'deprecated'", 0)) {
            String metric = "metric:" + id(row);
            node(nodes, seen, metric, "metric", text(row, "metric_code"));
            if (row.get("source_table_id") != null) edge(edges, metric, "table:" + number(row, "source_table_id"), "source_table");
            if (row.get("logical_model_id") != null) edge(edges, metric, "model:" + number(row, "logical_model_id"), "logical_model");
        }
        for (var row : visible(username, "dimension", "semantic_dimension", "r.dimension_code, r.metadata_table_id", "r.status <> 'deprecated'", 0)) {
            String dim = "dimension:" + id(row);
            node(nodes, seen, dim, "dimension", text(row, "dimension_code"));
            if (row.get("metadata_table_id") != null) edge(edges, dim, "table:" + number(row, "metadata_table_id"), "metadata_table");
        }
        for (var row : visible(username, "model", "logical_model", "r.model_code, r.entities_json", "r.status <> 'deprecated'", 0)) {
            String model = "model:" + id(row);
            node(nodes, seen, model, "logical_model", text(row, "model_code"));
            try {
                JsonNode root = objectMapper.readTree(text(row, "entities_json"));
                if (root != null) root.path("entities").forEach(entity -> {
                    if (entity.path("tableId").canConvertToLong()) edge(edges, model, "table:" + entity.get("tableId").asLong(), "entity_table");
                });
            } catch (com.fasterxml.jackson.core.JsonProcessingException | IllegalArgumentException ignored) {
                // Invalid persisted graph data must not create speculative edges.
            }
        }
        edges.removeIf(edge -> !seen.contains(edge.get("from")) || !seen.contains(edge.get("to")));
        return Map.of("nodes", nodes, "edges", edges);
    }

    private List<Map<String, Object>> visible(String username, String resourceType, String table, String columns, String predicate, int limit) {
        // All identifiers and predicates are private constants. Domain context is read from persisted rows.
        var rows = jdbc.queryForList("SELECT r.id, " + columns + ", d.id AS permission_domain_id, d.domain_code AS permission_domain_code FROM metadata."
                + table + " r LEFT JOIN metadata.business_domain d ON d.id = r.business_domain_id WHERE "
                + predicate + " ORDER BY r.id" + (limit > 0 ? " LIMIT " + limit : ""));
        List<Map<String, Object>> visible = new ArrayList<>();
        for (int offset = 0; offset < rows.size(); offset += AUTH_BATCH_SIZE) {
            var batch = rows.subList(offset, Math.min(offset + AUTH_BATCH_SIZE, rows.size()));
            Map<Long, Map<String, String>> contexts = new LinkedHashMap<>();
            for (var row : batch) {
                Map<String, String> context = new HashMap<>();
                if (row.get("permission_domain_id") != null) {
                    context.put("domainId", Long.toString(number(row, "permission_domain_id")));
                    String code = text(row, "permission_domain_code");
                    if (code != null && !code.isBlank()) context.put("domainCode", code);
                }
                contexts.put(id(row), Map.copyOf(context));
            }
            var allowed = security.allowedIdsStrict(username, resourceType, "view", contexts);
            for (var row : batch) if (allowed.contains(id(row))) visible.add(row);
        }
        return visible;
    }

    private static long id(Map<String, Object> row) { return number(row, "id"); }
    private static long number(Map<String, Object> row, String column) { return ((Number) row.get(column)).longValue(); }
    private static String text(Map<String, Object> row, String column) { return (String) row.get(column); }
    private static void node(List<Map<String, Object>> nodes, Set<String> seen, String id, String type, String label) {
        if (seen.add(id)) nodes.add(Map.of("id", id, "type", type, "label", label == null ? id : label));
    }
    private static void edge(List<Map<String, Object>> edges, String from, String to, String relation) {
        edges.add(Map.of("from", from, "to", to, "relation", relation));
    }
}
