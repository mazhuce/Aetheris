package com.aetheris.metadata.controller;

import com.aetheris.metadata.dto.SemanticVersion;
import com.aetheris.metadata.entity.BusinessDomain;
import com.aetheris.metadata.entity.MetadataTable;
import com.aetheris.metadata.security.MetadataSecurity;
import com.aetheris.metadata.service.BusinessDomainService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.stereotype.Component;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;

/** Context comes from the persisted domain, never request JSON or query parameters. */
@Component
public class DomainPermissionContext {
    private final BusinessDomainService domains;
    public DomainPermissionContext(BusinessDomainService domains) { this.domains = domains; }
    public Map<String,String> of(Long id) {
        if (id == null) return Map.of();
        BusinessDomain domain = domains.get(id);
        if (domain == null || !id.equals(domain.getId())) return Map.of();
        return of(domain);
    }
    static Map<String,String> of(BusinessDomain domain) {
        if (domain == null || domain.getId() == null) return Map.of();
        return domain.getDomainCode() == null || domain.getDomainCode().isBlank()
                ? Map.of("domainId", domain.getId().toString())
                : Map.of("domainId", domain.getId().toString(), "domainCode", domain.getDomainCode());
    }

    static void requireTableView(HttpServletRequest request, MetadataSecurity security, MetadataTable table,
            Function<Long, Map<String, String>> context) {
        security.require(request, "table", table.getId(), "view", context.apply(table.getBusinessDomainId()));
    }

    static void requireTableQuery(HttpServletRequest request, MetadataSecurity security, MetadataTable table,
            Function<Long, Map<String, String>> context) {
        security.require(request, "table", table.getId(), "query", context.apply(table.getBusinessDomainId()));
        if (table.getDatasourceId() == null) throw new IllegalArgumentException("绑定表所属数据源不存在");
        security.require(request, "datasource", table.getDatasourceId(), "query", Map.of());
    }

    /** The caller already checked the current asset while holding its row lock. */
    static List<SemanticVersion> visibleHistory(HttpServletRequest request, MetadataSecurity security,
            String resource, Long assetId, Long currentDomain, List<SemanticVersion> versions,
            Function<Long, Map<String, String>> context) {
        var allowed = new HashMap<Long, Boolean>();
        allowed.put(currentDomain == null ? 0L : currentDomain, true);
        return versions.stream().filter(version -> {
            var field = version.snapshot() == null ? null : version.snapshot().get("businessDomainId");
            if (field == null || !field.isIntegralNumber() || !field.canConvertToLong() || field.longValue() < 0) {
                return allowed.computeIfAbsent(null, ignored ->
                        security.visibilityStrict(request, resource, "view").mode() == MetadataSecurity.ScopeMode.ALL);
            }
            return allowed.computeIfAbsent(field.longValue(), key -> {
                try {
                    security.require(request, resource, assetId, "view", context.apply(key == 0L ? null : key));
                    return true;
                } catch (MetadataSecurity.ForbiddenException denied) {
                    return false;
                }
            });
        }).toList();
    }
}
