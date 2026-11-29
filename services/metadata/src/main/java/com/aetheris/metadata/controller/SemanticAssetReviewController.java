package com.aetheris.metadata.controller;

import com.aetheris.metadata.entity.SemanticAssetReview;
import com.aetheris.metadata.security.MetadataSecurity;
import com.aetheris.metadata.service.SemanticAssetReviewService;
import com.aetheris.metadata.service.MetricDefinitionService;
import com.aetheris.metadata.service.SemanticDimensionService;
import com.aetheris.metadata.service.LogicalModelService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import java.time.OffsetDateTime;
import java.util.*;
import java.util.function.BiFunction;

@RestController
@RequestMapping("/api/metadata/semantic-reviews")
public class SemanticAssetReviewController {
    private static final Map<String, String> RESOURCES = Map.of(
            "logical_model", "model", "semantic_dimension", "dimension", "metric_definition", "metric");
    private final SemanticAssetReviewService service;
    private final MetadataSecurity security;
    private final MetricDefinitionService metricService;
    private final SemanticDimensionService dimensionService;
    private final LogicalModelService modelService;
    private DomainPermissionContext permissionContext;

    public SemanticAssetReviewController(SemanticAssetReviewService service, MetadataSecurity security,
            MetricDefinitionService metricService, SemanticDimensionService dimensionService, LogicalModelService modelService) {
        this.service = service; this.security = security; this.metricService = metricService;
        this.dimensionService = dimensionService; this.modelService = modelService;
    }
    @Autowired public void setPermissionContext(DomainPermissionContext context) { this.permissionContext = context; }

    @GetMapping
    public List<SemanticAssetReview> list(HttpServletRequest request,
            @RequestParam(required=false) String assetType, @RequestParam(required=false) String status) {
        String username = security.requireIdentity(request).username();
        var type = assetType == null || assetType.isBlank() ? null : assetType.strip().toLowerCase(Locale.ROOT);
        Set<String> types = type == null ? RESOURCES.keySet() : Set.of(type);
        Map<String, MetadataSecurity.ScopeMode> scopes = new HashMap<>();
        for (String candidate : types) {
            var scope = security.visibilityStrict(request, resource(candidate), "publish");
            if (scope.mode() != MetadataSecurity.ScopeMode.IDS || !scope.ids().isEmpty()) {
                scopes.put(candidate, scope.mode());
            }
        }
        if (scopes.isEmpty()) return List.of();
        var reviews = service.list(scopes.keySet(), status);
        Map<String, Set<Long>> idsByType = new LinkedHashMap<>();
        for (var review : reviews) {
            if (scopes.get(review.getAssetType()) != MetadataSecurity.ScopeMode.ALL) {
                idsByType.computeIfAbsent(review.getAssetType(), ignored -> new LinkedHashSet<>()).add(review.getAssetId());
            }
        }
        Set<Long> visibleReviews = new HashSet<>();
        Map<Long, Map<String, String>> domainCache = new HashMap<>();
        for (var entry : idsByType.entrySet()) {
            var ids = List.copyOf(entry.getValue());
            var assets = new HashMap<Long, SemanticAssetReviewService.AssetState>();
            Set<Long> allowedIds = new HashSet<>();
            for (int start = 0; start < ids.size(); start += 500) {
                var batch = service.reviewAssets(entry.getKey(), ids.subList(start, Math.min(start + 500, ids.size())));
                assets.putAll(batch);
                Map<Long, Map<String, String>> contexts = new LinkedHashMap<>();
                batch.forEach((id, asset) -> contexts.put(id, asset.domainId() == null ? Map.of()
                        : domainCache.computeIfAbsent(asset.domainId(), this::domainCtx)));
                allowedIds.addAll(security.allowedIdsStrict(username, resource(entry.getKey()), "publish", contexts));
            }
            for (var review : reviews) {
                var asset = assets.get(review.getAssetId());
                if (entry.getKey().equals(review.getAssetType()) && asset != null
                        && allowedIds.contains(review.getAssetId()) && asset.matchesDraft(review)) {
                    visibleReviews.add(review.getId());
                }
            }
        }
        return reviews.stream().filter(review -> scopes.get(review.getAssetType()) == MetadataSecurity.ScopeMode.ALL
                || visibleReviews.contains(review.getId())).toList();
    }

    @PostMapping("/{assetType}/{assetId}")
    public SemanticAssetReview submit(HttpServletRequest request, @PathVariable String assetType,
            @PathVariable Long assetId, @RequestBody ReviewRequest body) {
        security.requireIdentity(request);
        return withLockedAsset(request, assetType, assetId, (domain, validate) -> {
            String user = security.require(request, resource(assetType), assetId, "update", domainCtx(domain)).username();
            validate.run();
            return service.submit(assetType, assetId, user, body == null ? null : body.changeNote(),
                    body == null ? null : body.publishWindowStart(), body == null ? null : body.publishWindowEnd());
        });
    }

    @PostMapping("/{id}/approve")
    public SemanticAssetReview approve(HttpServletRequest request, @PathVariable Long id, @RequestBody ReviewDecision body) {
        return decide(request, id, body, true);
    }
    @PostMapping("/{id}/reject")
    public SemanticAssetReview reject(HttpServletRequest request, @PathVariable Long id, @RequestBody ReviewDecision body) {
        return decide(request, id, body, false);
    }
    private SemanticAssetReview decide(HttpServletRequest request, Long id, ReviewDecision body, boolean approve) {
        security.requireIdentity(request);
        var route = service.require(id);
        String type = route.getAssetType();
        Long assetId = route.getAssetId();
        return withLockedAsset(request, type, assetId, (domain, validate) -> {
            String user = security.require(request, resource(type), assetId, "publish", domainCtx(domain)).username();
            return service.decide(id, user, approve, body == null ? null : body.comment(), type, assetId);
        });
    }

    private <T> T withLockedAsset(HttpServletRequest request, String type, Long id,
            BiFunction<Long, Runnable, T> action) {
        return switch (type) {
            case "logical_model" -> modelService.withLockedAsset(id, asset -> action.apply(asset.getBusinessDomainId(),
                    () -> modelService.validateAuthorized(asset,
                            table -> DomainPermissionContext.requireTableView(request, security, table, this::domainCtx))));
            case "semantic_dimension" -> dimensionService.withLockedAsset(id, asset -> action.apply(asset.getBusinessDomainId(),
                    () -> dimensionService.validateAuthorized(asset,
                            table -> DomainPermissionContext.requireTableQuery(request, security, table, this::domainCtx))));
            case "metric_definition" -> metricService.withLockedAsset(id, asset -> action.apply(asset.getBusinessDomainId(),
                    () -> metricService.validateAuthorized(asset,
                            table -> DomainPermissionContext.requireTableQuery(request, security, table, this::domainCtx))));
            default -> throw new IllegalArgumentException("不支持的语义资产类型");
        };
    }
    private Map<String, String> domainCtx(Long domainId) {
        return permissionContext == null ? (domainId == null ? Map.of() : Map.of("domainId", domainId.toString())) : permissionContext.of(domainId);
    }
    private String resource(String type) {
        String resource = RESOURCES.get(type);
        if (resource == null) throw new IllegalArgumentException("不支持的语义资产类型");
        return resource;
    }

    @ExceptionHandler(IllegalArgumentException.class)
    ResponseEntity<Map<String, String>> invalidRequest(IllegalArgumentException error) {
        return ResponseEntity.badRequest().body(Map.of("message", error.getMessage()));
    }

    @ExceptionHandler(IllegalStateException.class)
    ResponseEntity<Map<String, String>> reviewConflict(IllegalStateException error) {
        return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("message", error.getMessage()));
    }

    @ExceptionHandler({MetricDefinitionService.NotFoundException.class, LogicalModelService.NotFoundException.class,
            SemanticDimensionService.NotFoundException.class})
    ResponseEntity<Void> missingAsset() {
        return ResponseEntity.notFound().build();
    }
    public record ReviewRequest(String changeNote, OffsetDateTime publishWindowStart, OffsetDateTime publishWindowEnd) {}
    public record ReviewDecision(String comment) {}
}
