package com.aetheris.metadata.controller;

import com.aetheris.metadata.dto.SemanticVersion;
import com.aetheris.metadata.entity.LogicalModel;
import com.aetheris.metadata.security.MetadataSecurity;
import com.aetheris.metadata.service.LogicalModelService;
import com.aetheris.metadata.service.SemanticAssetReviewService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/metadata/logical-models")
public class LogicalModelController {
    private DomainPermissionContext permissionContext;
    @org.springframework.beans.factory.annotation.Autowired
    public void setPermissionContext(DomainPermissionContext context) { this.permissionContext = context; }
    private final LogicalModelService service;
    private final MetadataSecurity security;
    private final SemanticAssetReviewService reviewService;

    public LogicalModelController(LogicalModelService service, MetadataSecurity security, SemanticAssetReviewService reviewService) {
        this.service = service;
        this.security = security;
        this.reviewService = reviewService;
    }

    @GetMapping public List<LogicalModel> list(HttpServletRequest request,
                                               @RequestParam(required = false) String keyword,
                                               @RequestParam(required = false) String status) {
        MetadataSecurity.Scope scope = security.visibility(request, "model", "view");
        return switch (scope.mode()) {
            case ALL -> service.list(keyword, status);
            case IDS -> service.list(keyword, status, scope.ids());
            case OPAQUE -> filteredList(request, service.list(keyword, status));
        };
    }

    @GetMapping("/{id}") public LogicalModel get(HttpServletRequest request, @PathVariable Long id) {
        LogicalModel model = service.require(id);
        security.require(request, "model", id, "view", domainCtx(model.getBusinessDomainId()));
        return model;
    }

    @GetMapping("/{id}/versions") public List<SemanticVersion> versions(HttpServletRequest request, @PathVariable Long id) {
        return withAuthorizedAsset(request, id, "view", (asset, username) ->
                DomainPermissionContext.visibleHistory(request, security, "model", id,
                        asset.getBusinessDomainId(), service.versions(id), this::domainCtx));
    }

    @PostMapping public LogicalModel create(HttpServletRequest request, @Valid @RequestBody LogicalModel model) {
        String username = security.require(request, "model", null, "create",
                domainCtx(model.getBusinessDomainId())).username();
        return service.create(model, username);
    }

    @PutMapping("/{id}") public LogicalModel update(HttpServletRequest request, @PathVariable Long id,
                                                    @Valid @RequestBody LogicalModel model) {
        security.requireIdentity(request);
        return service.updateAuthorized(id, model, existing -> {
            security.require(request, "model", id, "update", domainCtx(existing.getBusinessDomainId()));
            if (!java.util.Objects.equals(existing.getBusinessDomainId(), model.getBusinessDomainId())) {
                security.require(request, "model", null, "create", domainCtx(model.getBusinessDomainId()));
            }
            reviewService.withdrawOpen("logical_model", id);
        });
    }

    @PostMapping("/{id}/validate") public Map<String, Object> validate(HttpServletRequest request, @PathVariable Long id) {
        return withAuthorizedAsset(request, id, "query", (asset, username) ->
                service.validateAuthorized(asset, table -> DomainPermissionContext.requireTableView(request, security, table, this::domainCtx)));
    }

    @PostMapping("/{id}/publish") public LogicalModel publish(HttpServletRequest request, @PathVariable Long id) {
        return withAuthorizedAsset(request, id, "publish", (asset, username) -> {
            requirePublishedDomain(request, id, asset, "publish");
            var review = reviewService.requireApproved("logical_model", id, asset.getVersion());
            var published = service.publishAuthorized(asset, username,
                    table -> DomainPermissionContext.requireTableView(request, security, table, this::domainCtx));
            reviewService.markPublished(review.getId());
            return published;
        });
    }

    @PostMapping("/{id}/new-version") public LogicalModel newVersion(HttpServletRequest request, @PathVariable Long id) {
        return withAuthorizedAsset(request, id, "update", (asset, username) -> {
            reviewService.withdrawOpen("logical_model", id);
            return service.newVersion(id);
        });
    }

    @PostMapping("/{id}/discard-draft") public LogicalModel discardDraft(HttpServletRequest request, @PathVariable Long id) {
        return withAuthorizedAsset(request, id, "update", (asset, username) -> {
            if (asset.getPublishedVersion() != null && "draft".equals(asset.getStatus())) {
                var published = service.requirePublished(id);
                if (!java.util.Objects.equals(asset.getBusinessDomainId(), published.getBusinessDomainId())) {
                    security.require(request, "model", null, "create", domainCtx(published.getBusinessDomainId()));
                }
            }
            reviewService.withdrawOpen("logical_model", id);
            return service.discardDraft(id);
        });
    }

    @PostMapping("/{id}/deprecate") public LogicalModel deprecate(HttpServletRequest request, @PathVariable Long id) {
        return withAuthorizedAsset(request, id, "deprecate", (asset, username) -> {
            requirePublishedDomain(request, id, asset, "deprecate");
            reviewService.withdrawOpen("logical_model", id);
            return service.deprecate(id);
        });
    }

    @DeleteMapping("/{id}") public ResponseEntity<Void> delete(HttpServletRequest request, @PathVariable Long id) {
        return withAuthorizedAsset(request, id, "delete", (asset, username) -> {
            reviewService.withdrawOpen("logical_model", id);
            service.remove(id);
            return ResponseEntity.noContent().build();
        });
    }

    private <T> T withAuthorizedAsset(HttpServletRequest request, Long id, String action,
            java.util.function.BiFunction<LogicalModel, String, T> operation) {
        security.requireIdentity(request);
        return service.withLockedAsset(id, asset -> operation.apply(asset,
                security.require(request, "model", id, action, domainCtx(asset.getBusinessDomainId())).username()));
    }

    private void requirePublishedDomain(HttpServletRequest request, Long id, LogicalModel asset, String action) {
        if (asset.getPublishedVersion() == null || !"draft".equals(asset.getStatus())) return;
        var published = service.requirePublished(id);
        if (!java.util.Objects.equals(asset.getBusinessDomainId(), published.getBusinessDomainId())) {
            security.require(request, "model", id, action, domainCtx(published.getBusinessDomainId()));
        }
    }

    private List<LogicalModel> filteredList(HttpServletRequest request, List<LogicalModel> models) {
        String username = security.requireIdentity(request).username();
        java.util.Set<Long> allowed = security.allowedIds(username, "model", "view",
                models.stream().collect(java.util.stream.Collectors.toMap(LogicalModel::getId,
                        model -> domainCtx(model.getBusinessDomainId()), (left, right) -> left)));
        return models.stream()
                .filter(model -> allowed.contains(model.getId()))
                .toList();
    }

    private Map<String, String> domainCtx(Long domainId) {
        return permissionContext == null
                ? (domainId == null ? Map.of() : Map.of("domainId", String.valueOf(domainId)))
                : permissionContext.of(domainId);
    }

    @ExceptionHandler(LogicalModelService.NotFoundException.class)
    public ResponseEntity<Map<String, String>> notFound(RuntimeException error) {
        return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("message", error.getMessage()));
    }

    @ExceptionHandler({IllegalArgumentException.class, IllegalStateException.class})
    public ResponseEntity<Map<String, String>> badRequest(RuntimeException error) {
        return ResponseEntity.badRequest().body(Map.of("message", error.getMessage()));
    }
}
