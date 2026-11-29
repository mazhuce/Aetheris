package com.aetheris.metadata.controller;

import com.aetheris.metadata.entity.MetadataTable;
import com.aetheris.metadata.entity.TableTag;
import com.aetheris.metadata.security.MetadataSecurity;
import com.aetheris.metadata.service.MetadataTableService;
import com.aetheris.metadata.service.TableTagService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * 标签资产端点：
 * - GET  /api/metadata/table-tags         → 按标签名分组的资产清单（标签 → 表列表）
 * - POST /api/metadata/table-tags         → 给表打标签（幂等，要求表更新权限）
 * - DELETE /api/metadata/table-tags/{id}  → 删除标签关系（要求当前表更新权限）
 *
 * <p>表已删除时，仅全局表查看权限可追溯遗留标签。
 */
@RestController
@RequestMapping("/api/metadata/table-tags")
public class TableTagController {
    private DomainPermissionContext permissionContext;
    @org.springframework.beans.factory.annotation.Autowired
    public void setPermissionContext(DomainPermissionContext context) { this.permissionContext = context; }

    private final TableTagService tagService;
    private final MetadataTableService tableService;
    private final MetadataSecurity security;

    public TableTagController(TableTagService tagService, MetadataTableService tableService,
                              MetadataSecurity security) {
        this.tagService = tagService;
        this.tableService = tableService;
        this.security = security;
    }

    /** 标签分组视图：[{ tag, tableCount, tables: [{id, tableId, tableName, createdBy}] }]。 */
    @GetMapping
    public List<Map<String, Object>> groups(HttpServletRequest request) {
        var identity = security.requireIdentity(request);
        var scope = security.visibilityStrict(request, "table", "view");
        if (scope.mode() == MetadataSecurity.ScopeMode.IDS && scope.ids().isEmpty()) return List.of();
        List<TableTag> tags = tagService.listAll();
        if (tags.isEmpty()) return List.of();
        Set<Long> tableIds = tags.stream().map(TableTag::getMetadataTableId).collect(Collectors.toSet());
        Map<Long, MetadataTable> tablesById = tableService.listByIds(tableIds).stream()
                .collect(Collectors.toMap(MetadataTable::getId, table -> table));
        if (scope.mode() != MetadataSecurity.ScopeMode.ALL) {
            var permissions = new HashMap<Long, Map<String, String>>();
            var contextsByDomain = new HashMap<Long, Map<String, String>>();
            tablesById.forEach((id, table) -> permissions.put(id,
                    contextsByDomain.computeIfAbsent(table.getBusinessDomainId(), this::domainCtx)));
            var visible = security.allowedIdsStrict(identity.username(), "table", "view", permissions);
            tags = tags.stream().filter(tag -> visible.contains(tag.getMetadataTableId())).toList();
        }
        Map<String, List<TableTag>> grouped = tagService.groupByName(tags);
        return grouped.entrySet().stream()
                .map(entry -> {
                    List<Map<String, Object>> tables = new ArrayList<>();
                    for (TableTag tag : entry.getValue()) {
                        Map<String, Object> item = new HashMap<>();
                        item.put("id", tag.getId());
                        item.put("tableId", tag.getMetadataTableId());
                        MetadataTable table = tablesById.get(tag.getMetadataTableId());
                        item.put("tableName", table == null ? "（表已删除）" : table.getTableName());
                        item.put("createdBy", tag.getCreatedBy());
                        item.put("createdAt", tag.getCreatedAt());
                        tables.add(item);
                    }
                    Map<String, Object> group = new HashMap<>();
                    group.put("tag", entry.getKey());
                    group.put("tableCount", tables.size());
                    group.put("tables", tables);
                    return group;
                })
                // 标签多的排前面，资产页的浏览价值优先
                .sorted((a, b) -> Integer.compare((int) b.get("tableCount"), (int) a.get("tableCount")))
                .toList();
    }

    public record TagRequest(Long tableId, String tag) {
    }

    @PostMapping
    public ResponseEntity<?> add(
            HttpServletRequest request,
            @RequestBody TagRequest tagRequest) {
        if (tagRequest.tableId() == null || tagRequest.tag() == null || tagRequest.tag().isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("message", "tableId 与 tag 不能为空"));
        }
        if (tagRequest.tag().length() > 64) {
            return ResponseEntity.badRequest().body(Map.of("message", "标签长度不能超过 64 字符"));
        }
        MetadataTable table = tableService.getById(tagRequest.tableId());
        if (table == null) {
            return ResponseEntity.status(404).body(Map.of("message", "目标表不存在"));
        }
        String username = security.require(request, "table", tagRequest.tableId(), "update",
                domainCtx(table.getBusinessDomainId())).username();
        return ResponseEntity.ok(tagService.add(tagRequest.tableId(), tagRequest.tag().trim(), username));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<?> remove(
            HttpServletRequest request,
            @PathVariable Long id) {
        security.requireIdentity(request);
        TableTag tag = tagService.getById(id);
        if (tag == null) {
            return ResponseEntity.notFound().build();
        }
        MetadataTable table = tableService.getById(tag.getMetadataTableId());
        if (table == null) {
            security.requireUnrestricted(request, "table", "update");
        } else {
            security.require(request, "table", table.getId(), "update", domainCtx(table.getBusinessDomainId()));
        }
        return tagService.remove(id) ? ResponseEntity.noContent().build() : ResponseEntity.notFound().build();
    }

    private Map<String, String> domainCtx(Long domainId) {
        return permissionContext == null
                ? (domainId == null ? Map.of() : Map.of("domainId", String.valueOf(domainId)))
                : permissionContext.of(domainId);
    }
}
