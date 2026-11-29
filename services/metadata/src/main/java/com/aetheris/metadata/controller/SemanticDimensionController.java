package com.aetheris.metadata.controller;

import com.aetheris.metadata.dto.SemanticVersion;
import com.aetheris.metadata.entity.SemanticDimension;
import com.aetheris.metadata.security.MetadataSecurity;
import com.aetheris.metadata.service.SemanticDimensionService;
import com.aetheris.metadata.service.SemanticAssetReviewService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/metadata/semantic-dimensions")
public class SemanticDimensionController {
    private DomainPermissionContext permissionContext;
    @org.springframework.beans.factory.annotation.Autowired
    public void setPermissionContext(DomainPermissionContext context) { this.permissionContext = context; }
    private final SemanticDimensionService service;
    private final MetadataSecurity security;
    private final SemanticAssetReviewService reviewService;

    public SemanticDimensionController(SemanticDimensionService service, MetadataSecurity security, SemanticAssetReviewService reviewService) {
        this.service = service;
        this.security = security;
        this.reviewService = reviewService;
    }

    @GetMapping
    public List<SemanticDimension> list(HttpServletRequest request,
                                        @RequestParam(required = false) String keyword,
                                        @RequestParam(required = false) String status,
                                        @RequestParam(required = false) Long tableId) {
        if (tableId != null) {
            // 按表过滤时先判定该表的读取权限，避免借表 id 枚举跨域维度。
            security.require(request, "table", tableId, "view", Map.of());
        }
        MetadataSecurity.Scope scope = security.visibility(request, "dimension", "view");
        return switch (scope.mode()) {
            case ALL -> service.list(keyword, status, tableId);
            case IDS -> service.list(keyword, status, tableId, scope.ids());
            case OPAQUE -> filteredList(request, service.list(keyword, status, tableId));
        };
    }

    @GetMapping("/{id}") public SemanticDimension get(HttpServletRequest request, @PathVariable Long id) {
        SemanticDimension dimension = service.require(id);
        security.require(request, "dimension", id, "view", domainCtx(dimension.getBusinessDomainId()));
        return dimension;
    }

    @GetMapping("/{id}/versions") public List<SemanticVersion> versions(HttpServletRequest request, @PathVariable Long id) {
        return withAuthorizedAsset(request, id, "view", (asset, username) ->
                DomainPermissionContext.visibleHistory(request, security, "dimension", id,
                        asset.getBusinessDomainId(), service.versions(id), this::domainCtx));
    }

    @PostMapping public SemanticDimension create(HttpServletRequest request, @Valid @RequestBody SemanticDimension input) {
        String username = security.require(request, "dimension", null, "create",
                domainCtx(input.getBusinessDomainId())).username();
        return service.create(input, username);
    }

    @PutMapping("/{id}") public SemanticDimension update(HttpServletRequest request, @PathVariable Long id,
                                                         @Valid @RequestBody SemanticDimension input) {
        security.requireIdentity(request);
        return service.updateAuthorized(id, input, existing -> {
            security.require(request, "dimension", id, "update", domainCtx(existing.getBusinessDomainId()));
            if (!java.util.Objects.equals(existing.getBusinessDomainId(), input.getBusinessDomainId())) {
                security.require(request, "dimension", null, "create", domainCtx(input.getBusinessDomainId()));
            }
            reviewService.withdrawOpen("semantic_dimension", id);
        });
    }

    @PostMapping("/{id}/validate") public Map<String, Object> validate(HttpServletRequest request, @PathVariable Long id) {
        return withAuthorizedAsset(request, id, "query", (asset, username) ->
                service.validateAuthorized(asset, table -> DomainPermissionContext.requireTableQuery(request, security, table, this::domainCtx)));
    }

    @PostMapping("/{id}/publish") public SemanticDimension publish(HttpServletRequest request, @PathVariable Long id) {
        return withAuthorizedAsset(request, id, "publish", (asset, username) -> {
            requirePublishedDomain(request, id, asset, "publish");
            var review = reviewService.requireApproved("semantic_dimension", id, asset.getVersion());
            var published = service.publishAuthorized(asset, username,
                    table -> DomainPermissionContext.requireTableQuery(request, security, table, this::domainCtx));
            reviewService.markPublished(review.getId());
            return published;
        });
    }

    @PostMapping("/{id}/new-version") public SemanticDimension newVersion(HttpServletRequest request, @PathVariable Long id) {
        return withAuthorizedAsset(request, id, "update", (asset, username) -> {
            reviewService.withdrawOpen("semantic_dimension", id);
            return service.newVersion(id);
        });
    }

    @PostMapping("/{id}/discard-draft") public SemanticDimension discardDraft(HttpServletRequest request, @PathVariable Long id) {
        return withAuthorizedAsset(request, id, "update", (asset, username) -> {
            if (asset.getPublishedVersion() != null && "draft".equals(asset.getStatus())) {
                var published = service.requirePublished(id);
                if (!java.util.Objects.equals(asset.getBusinessDomainId(), published.getBusinessDomainId())) {
                    security.require(request, "dimension", null, "create", domainCtx(published.getBusinessDomainId()));
                }
            }
            reviewService.withdrawOpen("semantic_dimension", id);
            return service.discardDraft(id);
        });
    }

    @PostMapping("/{id}/deprecate") public SemanticDimension deprecate(HttpServletRequest request, @PathVariable Long id) {
        return withAuthorizedAsset(request, id, "deprecate", (asset, username) -> {
            requirePublishedDomain(request, id, asset, "deprecate");
            reviewService.withdrawOpen("semantic_dimension", id);
            return service.deprecate(id);
        });
    }

    @DeleteMapping("/{id}") public ResponseEntity<Void> delete(HttpServletRequest request, @PathVariable Long id) {
        return withAuthorizedAsset(request, id, "delete", (asset, username) -> {
            reviewService.withdrawOpen("semantic_dimension", id);
            service.delete(id);
            return ResponseEntity.noContent().build();
        });
    }

    private <T> T withAuthorizedAsset(HttpServletRequest request, Long id, String action,
            java.util.function.BiFunction<SemanticDimension, String, T> operation) {
        security.requireIdentity(request);
        return service.withLockedAsset(id, asset -> operation.apply(asset,
                security.require(request, "dimension", id, action, domainCtx(asset.getBusinessDomainId())).username()));
    }

    private void requirePublishedDomain(HttpServletRequest request, Long id, SemanticDimension asset, String action) {
        if (asset.getPublishedVersion() == null || !"draft".equals(asset.getStatus())) return;
        var published = service.requirePublished(id);
        if (!java.util.Objects.equals(asset.getBusinessDomainId(), published.getBusinessDomainId())) {
            security.require(request, "dimension", id, action, domainCtx(published.getBusinessDomainId()));
        }
    }

    private List<SemanticDimension> filteredList(HttpServletRequest request, List<SemanticDimension> dimensions) {
        String username = security.requireIdentity(request).username();
        java.util.Set<Long> allowed = security.allowedIds(username, "dimension", "view",
                dimensions.stream().collect(java.util.stream.Collectors.toMap(SemanticDimension::getId,
                        dimension -> domainCtx(dimension.getBusinessDomainId()), (left, right) -> left)));
        return dimensions.stream()
                .filter(dimension -> allowed.contains(dimension.getId()))
                .toList();
    }

    private Map<String, String> domainCtx(Long domainId) {
        return permissionContext == null
                ? (domainId == null ? Map.of() : Map.of("domainId", String.valueOf(domainId)))
                : permissionContext.of(domainId);
    }

    @ExceptionHandler(SemanticDimensionService.NotFoundException.class)
    public ResponseEntity<Map<String, String>> notFound(RuntimeException error) {
        return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("message", error.getMessage()));
    }

    @ExceptionHandler({IllegalArgumentException.class, IllegalStateException.class})
    public ResponseEntity<Map<String, String>> badRequest(RuntimeException error) {
        return ResponseEntity.badRequest().body(Map.of("message", error.getMessage()));
    }
}
