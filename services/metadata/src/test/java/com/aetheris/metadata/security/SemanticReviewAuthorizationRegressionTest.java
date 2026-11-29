package com.aetheris.metadata.security;

import com.aetheris.metadata.controller.*;
import com.aetheris.metadata.entity.*;
import com.aetheris.metadata.service.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.mock.web.MockHttpServletRequest;
import java.time.OffsetDateTime;
import java.util.*;
import java.util.function.Function;
import java.util.function.Consumer;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class SemanticReviewAuthorizationRegressionTest {
    private static final Set<String> TYPES = Set.of("logical_model", "metric_definition", "semantic_dimension");
    private static final OffsetDateTime UPDATED = OffsetDateTime.parse("2026-01-01T00:00:00Z");
    private static final SemanticAssetReviewService.AssetState DRAFT =
            new SemanticAssetReviewService.AssetState(2L, "draft", 1, UPDATED);
    private final SemanticAssetReviewService reviews = mock(SemanticAssetReviewService.class);
    private final MetadataSecurity security = mock(MetadataSecurity.class);
    private final MetricDefinitionService metrics = mock(MetricDefinitionService.class);
    private final SemanticDimensionService dimensions = mock(SemanticDimensionService.class);
    private final LogicalModelService models = mock(LogicalModelService.class);
    private final DomainPermissionContext domains = mock(DomainPermissionContext.class);
    private final MockHttpServletRequest request = new MockHttpServletRequest();
    private SemanticAssetReviewController controller;

    @BeforeEach void setup() {
        controller = new SemanticAssetReviewController(reviews, security, metrics, dimensions, models);
        controller.setPermissionContext(domains);
        when(domains.of(2L)).thenReturn(Map.of("domainId", "2", "domainCode", "SALES"));
        when(security.requireIdentity(request)).thenReturn(new AetherisIdentity(17L, "editor"));
        when(security.visibilityStrict(eq(request), anyString(), eq("publish")))
                .thenReturn(new MetadataSecurity.Scope(MetadataSecurity.ScopeMode.OPAQUE, List.of()));
    }

    @Test void listUsesEachObjectsPublishPermissionAndDeduplicatesAssets() {
        var a = review(1L, "logical_model", 7L); var b = review(2L, "logical_model", 7L);
        var c = review(3L, "metric_definition", 8L); var d = review(4L, "semantic_dimension", 9L);
        when(reviews.list(TYPES, null)).thenReturn(List.of(a,b,c,d));
        when(reviews.reviewAssets("logical_model", List.of(7L))).thenReturn(Map.of(7L, DRAFT));
        when(reviews.reviewAssets("metric_definition", List.of(8L))).thenReturn(Map.of(8L, DRAFT));
        when(reviews.reviewAssets("semantic_dimension", List.of(9L))).thenReturn(Map.of(9L, DRAFT));
        when(security.allowedIdsStrict(eq("editor"), eq("model"), eq("publish"), anyMap())).thenReturn(Set.of(7L));
        when(security.allowedIdsStrict(eq("editor"), eq("metric"), eq("publish"), anyMap())).thenReturn(Set.of());
        when(security.allowedIdsStrict(eq("editor"), eq("dimension"), eq("publish"), anyMap())).thenReturn(Set.of(9L));
        assertThat(controller.list(request, null, null)).containsExactly(a,b,d);
        verify(reviews).reviewAssets("logical_model", List.of(7L));
        verify(domains).of(2L);
        verify(security, never()).require(any(), anyString(), any(), anyString(), anyMap());
        verify(security).allowedIdsStrict("editor", "model", "publish", Map.of(7L, Map.of("domainId", "2", "domainCode", "SALES")));
    }

    @Test void listBatchesAndFailsClosedWhenAuthorizationIsUnavailable() {
        var rows = java.util.stream.LongStream.rangeClosed(1,1001).mapToObj(id -> review(id, "logical_model", id)).toList();
        when(reviews.list(TYPES,null)).thenReturn(rows);
        List<Integer> sizes = new ArrayList<>();
        when(reviews.reviewAssets(eq("logical_model"), anyList())).thenAnswer(call -> {
            List<Long> ids = call.getArgument(1); sizes.add(ids.size());
            Map<Long, SemanticAssetReviewService.AssetState> result = new HashMap<>();
            ids.forEach(id -> result.put(id, DRAFT));
            return result;
        });
        when(security.allowedIdsStrict(eq("editor"), eq("model"), eq("publish"), anyMap()))
                .thenAnswer(call -> ((Map<Long,?>)call.getArgument(3)).keySet());
        assertThat(controller.list(request,null,null)).hasSize(1001);
        assertThat(sizes).containsExactly(500,500,1);
        when(security.allowedIdsStrict(eq("editor"), eq("model"), eq("publish"), anyMap()))
                .thenThrow(new MetadataSecurity.PermissionServiceUnavailableException("unavailable"));
        assertThatThrownBy(() -> controller.list(request,null,null)).isInstanceOf(MetadataSecurity.PermissionServiceUnavailableException.class);
    }

    @Test void scopedReviewersSeeCurrentDraftNotesOnly() {
        var current = review(1L, "logical_model", 7L);
        var olderDraft = review(2L, "logical_model", 7L);
        olderDraft.setRequestedAt(UPDATED.minusMinutes(1));
        var withdrawn = review(3L, "logical_model", 7L);
        withdrawn.setStatus("withdrawn");
        when(reviews.list(Set.of("logical_model"), null)).thenReturn(List.of(current, olderDraft, withdrawn));
        when(reviews.reviewAssets("logical_model", List.of(7L))).thenReturn(Map.of(7L, DRAFT));
        when(security.allowedIdsStrict(eq("editor"), eq("model"), eq("publish"), anyMap())).thenReturn(Set.of(7L));

        assertThat(controller.list(request, "logical_model", null)).containsExactly(current);
        when(security.visibilityStrict(request, "model", "publish"))
                .thenReturn(new MetadataSecurity.Scope(MetadataSecurity.ScopeMode.ALL, List.of()));
        assertThat(controller.list(request, "logical_model", null)).containsExactly(current, olderDraft, withdrawn);
    }

    @Test void noReviewPermissionSkipsStorage() {
        when(security.visibilityStrict(eq(request), anyString(), eq("publish")))
                .thenReturn(new MetadataSecurity.Scope(MetadataSecurity.ScopeMode.IDS, List.of()));
        assertThat(controller.list(request, null, null)).isEmpty();
        verifyNoInteractions(reviews);
    }

    @ParameterizedTest @ValueSource(strings={"logical_model","metric_definition","semantic_dimension"})
    void submissionAndDecisionAuthorizePersistedDomainInsideAssetLock(String type) {
        Runnable lockEntered = mock(Runnable.class);
        stubLock(type, lockEntered);
        String resource = resource(type);
        when(security.require(eq(request),eq(resource),eq(7L),anyString(),anyMap())).thenReturn(new AetherisIdentity(17L,"editor"));
        var review = review(5L,type,7L); when(reviews.require(5L)).thenReturn(review);
        controller.submit(request,type,7L,new SemanticAssetReviewController.ReviewRequest("ordinary change",null,null));
        controller.approve(request,5L,new SemanticAssetReviewController.ReviewDecision("approved"));
        var order = inOrder(lockEntered,security,reviews);
        order.verify(lockEntered).run();
        order.verify(security).require(request,resource,7L,"update",Map.of("domainId","2","domainCode","SALES"));
        order.verify(reviews).submit(type,7L,"editor","ordinary change",null,null);
        order.verify(reviews).require(5L);
        order.verify(lockEntered).run();
        order.verify(security).require(request,resource,7L,"publish",Map.of("domainId","2","domainCode","SALES"));
        order.verify(reviews).decide(5L,"editor",true,"approved",type,7L);
        verify(reviews,times(1)).require(5L);
    }

    @ParameterizedTest @ValueSource(strings={"logical_model","metric_definition","semantic_dimension"})
    void denialInsideLockNeverWritesReview(String type) {
        stubLock(type, () -> {});
        when(security.require(eq(request),eq(resource(type)),eq(7L),eq("update"),anyMap()))
                .thenThrow(new MetadataSecurity.ForbiddenException("denied"));
        assertThatThrownBy(() -> controller.submit(request,type,7L,null)).isInstanceOf(MetadataSecurity.ForbiddenException.class);
        verify(reviews,never()).submit(anyString(),anyLong(),anyString(),any(),any(),any());
    }

    @Test void metricReviewSubmissionRequiresAccessToTheLiveSourceBeforePersisting() {
        stubLock("metric_definition", () -> {});
        var table = new MetadataTable();
        table.setId(9L);
        table.setBusinessDomainId(2L);
        table.setDatasourceId(12L);
        when(security.require(request,"metric",7L,"update",Map.of("domainId","2","domainCode","SALES")))
                .thenReturn(new AetherisIdentity(17L,"editor"));
        when(metrics.validateAuthorized(any(), any())).thenAnswer(call -> {
            Consumer<MetadataTable> authorize = call.getArgument(1);
            authorize.accept(table);
            return Map.of("valid", true);
        });
        when(security.require(request,"datasource",12L,"query",Map.of()))
                .thenThrow(new MetadataSecurity.ForbiddenException("source not authorized"));

        assertThatThrownBy(() -> controller.submit(request,"metric_definition",7L,
                new SemanticAssetReviewController.ReviewRequest("Ordinary metric edit",null,null)))
                .isInstanceOf(MetadataSecurity.ForbiddenException.class);
        var order = inOrder(security);
        order.verify(security).require(request,"table",9L,"query",Map.of("domainId","2","domainCode","SALES"));
        order.verify(security).require(request,"datasource",12L,"query",Map.of());
        verify(reviews,never()).submit(anyString(),anyLong(),anyString(),any(),any(),any());
    }

    private void stubLock(String type, Runnable entered) {
        if (type.equals("logical_model")) {
            var asset = new LogicalModel(); asset.setBusinessDomainId(2L);
            doAnswer(call -> { entered.run(); Function<LogicalModel,Object> action=call.getArgument(1); return action.apply(asset); }).when(models).withLockedAsset(eq(7L),any());
        } else if (type.equals("metric_definition")) {
            var asset = new MetricDefinition(); asset.setBusinessDomainId(2L);
            doAnswer(call -> { entered.run(); Function<MetricDefinition,Object> action=call.getArgument(1); return action.apply(asset); }).when(metrics).withLockedAsset(eq(7L),any());
        } else {
            var asset = new SemanticDimension(); asset.setBusinessDomainId(2L);
            doAnswer(call -> { entered.run(); Function<SemanticDimension,Object> action=call.getArgument(1); return action.apply(asset); }).when(dimensions).withLockedAsset(eq(7L),any());
        }
    }
    private static String resource(String type) { return switch(type) { case "logical_model" -> "model"; case "metric_definition" -> "metric"; default -> "dimension"; }; }
    private static SemanticAssetReview review(Long id,String type,Long assetId) {
        var review = new SemanticAssetReview(); review.setId(id);review.setAssetType(type);review.setAssetId(assetId);
        review.setVersionNo(1); review.setStatus("pending"); review.setRequestedAt(UPDATED.plusSeconds(1));
        return review;
    }
}
