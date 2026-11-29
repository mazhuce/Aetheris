package com.aetheris.metadata.controller;

import com.aetheris.metadata.dto.MetricQueryRequest;
import com.aetheris.metadata.dto.SemanticVersion;
import com.aetheris.metadata.entity.MetricDefinition;
import com.aetheris.metadata.security.MetadataSecurity;
import com.aetheris.metadata.service.MetricDefinitionService;
import com.aetheris.metadata.service.SemanticAssetReviewService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/metadata/metric-definitions")
public class MetricDefinitionController {
    private com.aetheris.metadata.service.VisibleListPager pager;
    @org.springframework.beans.factory.annotation.Autowired
    public void setVisiblePager(com.aetheris.metadata.service.VisibleListPager pager) { this.pager=pager; }
    @org.springframework.beans.factory.annotation.Value("${aetheris.list.compat-max-candidates:100000}") private int compatMaxCandidates=100000;
    @org.springframework.beans.factory.annotation.Value("${aetheris.list.compat-max-rows:20000}") private int compatMaxRows=20000;
    private DomainPermissionContext permissionContext;
    @org.springframework.beans.factory.annotation.Autowired
    public void setPermissionContext(DomainPermissionContext context) { this.permissionContext = context; }
    private final MetricDefinitionService service;
    private final MetadataSecurity security;
    private final SemanticAssetReviewService reviewService;

    public MetricDefinitionController(MetricDefinitionService service, MetadataSecurity security, SemanticAssetReviewService reviewService) {
        this.service = service;
        this.security = security;
        this.reviewService = reviewService;
    }

    @GetMapping public List<MetricDefinition> list(HttpServletRequest request,
                                                   @RequestParam(required = false) String keyword,
                                                   @RequestParam(required = false) String status,
                                                   @RequestParam(defaultValue = "1") int page,
                                                   @RequestParam(defaultValue = "500") int size) {
        MetadataSecurity.Scope scope = security.visibilityStrict(request, "metric", "view");
        return switch (scope.mode()) {
            case ALL -> service.list(keyword, status, null, page, size);
            case IDS -> service.list(keyword, status, scope.ids(), page, size);
            case OPAQUE -> filteredList(request, keyword, status, page, size);
        };
    }

    @GetMapping("/page") public com.aetheris.metadata.dto.VisibleListPage<MetricDefinition> page(HttpServletRequest request,
            @RequestParam(required=false) String keyword,@RequestParam(required=false) String status,
            @RequestParam(defaultValue="50") int size,@RequestParam(required=false) String cursor) {
        return pager.metrics(request,keyword,status,size,cursor,"published".equals(status));
    }

    @GetMapping("/{id}") public MetricDefinition get(HttpServletRequest request, @PathVariable Long id) {
        MetricDefinition metric = service.require(id);
        security.require(request, "metric", id, "view", domainCtx(metric.getBusinessDomainId()));
        return metric;
    }

    @GetMapping("/{id}/versions") public List<SemanticVersion> versions(HttpServletRequest request, @PathVariable Long id) {
        return withAuthorizedAsset(request, id, "view", (asset, username) ->
                DomainPermissionContext.visibleHistory(request, security, "metric", id,
                        asset.getBusinessDomainId(), service.versions(id), this::domainCtx));
    }

    @PostMapping public MetricDefinition create(HttpServletRequest request, @Valid @RequestBody MetricDefinition metric) {
        String username = security.require(request, "metric", null, "create",
                domainCtx(metric.getBusinessDomainId())).username();
        return service.create(metric, username);
    }

    @PutMapping("/{id}") public MetricDefinition update(HttpServletRequest request, @PathVariable Long id,
                                                        @Valid @RequestBody MetricDefinition metric) {
        security.requireIdentity(request);
        return service.updateAuthorized(id, metric, existing -> {
            security.require(request, "metric", id, "update", domainCtx(existing.getBusinessDomainId()));
            if (!java.util.Objects.equals(existing.getBusinessDomainId(), metric.getBusinessDomainId())) {
                security.require(request, "metric", null, "create", domainCtx(metric.getBusinessDomainId()));
            }
            reviewService.withdrawOpen("metric_definition", id);
        });
    }

    @PostMapping("/{id}/validate") public Map<String, Object> validate(HttpServletRequest request, @PathVariable Long id) {
        return service.validateAuthorized(requireQueryAsset(request, id),
                table -> DomainPermissionContext.requireTableQuery(request, security, table, this::domainCtx));
    }

    @PostMapping("/{id}/preview") public Map<String, Object> preview(HttpServletRequest request, @PathVariable Long id,
            @Valid @RequestBody(required = false) MetricQueryRequest queryRequest) {
        return service.previewAuthorized(requireQueryAsset(request, id), queryRequest,
                table -> DomainPermissionContext.requireTableQuery(request, security, table, this::domainCtx));
    }

    @PostMapping("/{id}/publish") public MetricDefinition publish(HttpServletRequest request, @PathVariable Long id) {
        return withAuthorizedAsset(request, id, "publish", (asset, username) -> {
            requirePublishedDomain(request, id, asset, "publish");
            var review = reviewService.requireApproved("metric_definition", id, asset.getVersion());
            var published = service.publishAuthorized(asset, username,
                    table -> DomainPermissionContext.requireTableQuery(request, security, table, this::domainCtx));
            reviewService.markPublished(review.getId());
            return published;
        });
    }

    @PostMapping("/{id}/new-version") public MetricDefinition newVersion(HttpServletRequest request, @PathVariable Long id) {
        return withAuthorizedAsset(request, id, "update", (asset, username) -> {
            reviewService.withdrawOpen("metric_definition", id);
            return service.newVersion(id);
        });
    }

    @PostMapping("/{id}/discard-draft") public MetricDefinition discardDraft(HttpServletRequest request, @PathVariable Long id) {
        return withAuthorizedAsset(request, id, "update", (asset, username) -> {
            if (asset.getPublishedVersion() != null && "draft".equals(asset.getStatus())) {
                var published = service.requirePublished(asset.getMetricCode());
                if (!java.util.Objects.equals(asset.getBusinessDomainId(), published.getBusinessDomainId())) {
                    security.require(request, "metric", null, "create", domainCtx(published.getBusinessDomainId()));
                }
            }
            reviewService.withdrawOpen("metric_definition", id);
            return service.discardDraft(id);
        });
    }

    @PostMapping("/{id}/deprecate") public MetricDefinition deprecate(HttpServletRequest request, @PathVariable Long id) {
        return withAuthorizedAsset(request, id, "deprecate", (asset, username) -> {
            requirePublishedDomain(request, id, asset, "deprecate");
            reviewService.withdrawOpen("metric_definition", id);
            return service.deprecate(id);
        });
    }

    @DeleteMapping("/{id}") public ResponseEntity<Void> delete(HttpServletRequest request, @PathVariable Long id) {
        return withAuthorizedAsset(request, id, "delete", (asset, username) -> {
            reviewService.withdrawOpen("metric_definition", id);
            service.remove(id);
            return ResponseEntity.noContent().build();
        });
    }

    private <T> T withAuthorizedAsset(HttpServletRequest request, Long id, String action,
            java.util.function.BiFunction<MetricDefinition, String, T> operation) {
        security.requireIdentity(request);
        return service.withLockedAsset(id, asset -> operation.apply(asset,
                security.require(request, "metric", id, action, domainCtx(asset.getBusinessDomainId())).username()));
    }

    private void requirePublishedDomain(HttpServletRequest request, Long id, MetricDefinition asset, String action) {
        if (asset.getPublishedVersion() == null || !"draft".equals(asset.getStatus())) return;
        var published = service.requirePublished(asset.getMetricCode());
        if (!java.util.Objects.equals(asset.getBusinessDomainId(), published.getBusinessDomainId())) {
            security.require(request, "metric", id, action, domainCtx(published.getBusinessDomainId()));
        }
    }

    private MetricDefinition requireQueryAsset(HttpServletRequest request, Long id) {
        security.requireIdentity(request);
        MetricDefinition metric = service.require(id);
        security.require(request, "metric", id, "query", domainCtx(metric.getBusinessDomainId()));
        return metric;
    }

    private List<MetricDefinition> filteredList(HttpServletRequest request, String keyword,String status,
                                                int page, int size) {
        if (page < 1) throw new IllegalArgumentException("page 必须大于等于 1");
        if (size < 1 || size > MetricDefinitionService.MAX_PAGE_SIZE) {
            throw new IllegalArgumentException("size 必须在 1 到 " + MetricDefinitionService.MAX_PAGE_SIZE + " 之间");
        }
        String username = security.requireIdentity(request).username();
        long end=(long)page*size,from=end-size;
        if(end>compatMaxRows) throw new com.aetheris.metadata.service.VisibleListPager.ListLimitException();
        List<MetricDefinition> result=new java.util.ArrayList<>();long visible=0;int scanned=0;
        for(int candidatePage=1;;candidatePage++) {
            var metrics=service.list(keyword,status,null,candidatePage,MetricDefinitionService.MAX_PAGE_SIZE);
            scanned+=metrics.size();if(scanned>compatMaxCandidates) throw new com.aetheris.metadata.service.VisibleListPager.ListLimitException();
            var allowed=security.allowedIdsStrict(username,"metric","view",metrics.stream().collect(java.util.stream.Collectors.toMap(
                    MetricDefinition::getId,metric->domainCtx(metric.getBusinessDomainId()),(left,right)->left)));
            for(var metric:metrics) if(allowed.contains(metric.getId())) {
                if(visible++>=from) result.add(metric);
                if(result.size()==size) return result;
            }
            if(metrics.size()<MetricDefinitionService.MAX_PAGE_SIZE) return result;
            if(scanned>=compatMaxCandidates) throw new com.aetheris.metadata.service.VisibleListPager.ListLimitException();
        }
    }

    private Map<String, String> domainCtx(Long domainId) {
        return permissionContext == null
                ? (domainId == null ? Map.of() : Map.of("domainId", String.valueOf(domainId)))
                : permissionContext.of(domainId);
    }

    @ExceptionHandler(MetricDefinitionService.NotFoundException.class)
    public ResponseEntity<Map<String, String>> notFound(RuntimeException error) {
        return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("message", error.getMessage()));
    }

    @ExceptionHandler({IllegalArgumentException.class, IllegalStateException.class,org.springframework.web.method.annotation.MethodArgumentTypeMismatchException.class})
    public ResponseEntity<Map<String, String>> badRequest(RuntimeException error) {
        return ResponseEntity.badRequest().body(Map.of("message", error.getMessage()));
    }
    @ExceptionHandler(com.aetheris.metadata.service.VisibleListPager.ListLimitException.class)
    public ResponseEntity<Map<String,String>> listLimit(RuntimeException failure) {
        return ResponseEntity.status(503).body(Map.of("code","LIST_SCAN_LIMIT","message",failure.getMessage()));
    }
}
