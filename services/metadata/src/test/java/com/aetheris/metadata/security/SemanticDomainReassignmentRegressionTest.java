package com.aetheris.metadata.security;

import com.aetheris.metadata.controller.*;
import com.aetheris.metadata.entity.*;
import com.aetheris.metadata.service.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.mock.web.MockHttpServletRequest;
import java.util.Map;
import java.util.function.Consumer;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class SemanticDomainReassignmentRegressionTest {
    private final MetadataSecurity security = mock(MetadataSecurity.class);
    private final MockHttpServletRequest request = new MockHttpServletRequest();
    private record Edit(Runnable run, Runnable persisted, Consumer<Long> target) {}

    @ParameterizedTest @ValueSource(strings = {"model", "metric", "dimension"})
    void movingDomainsRequiresOldResourceUpdateAndTargetCreate(String type) {
        Edit edit = edit(type);
        edit.target.accept(2L);
        when(security.require(request, type, 7L, "update", Map.of("domainId", "1")))
                .thenReturn(new AetherisIdentity(17L, "editor"));
        when(security.require(request, type, null, "create", Map.of("domainId", "2")))
                .thenThrow(new MetadataSecurity.ForbiddenException("target denied"));
        assertThatThrownBy(edit.run::run).isInstanceOf(MetadataSecurity.ForbiddenException.class);
        verify(security).require(request, type, 7L, "update", Map.of("domainId", "1"));
        verify(security).require(request, type, null, "create", Map.of("domainId", "2"));
        verifyNoInteractions(edit.persisted);
    }

    @ParameterizedTest @ValueSource(strings = {"model", "metric", "dimension"})
    void targetAuthorizationDoesNotReplaceSourceAuthorization(String type) {
        Edit edit = edit(type);
        edit.target.accept(2L);
        when(security.require(request, type, 7L, "update", Map.of("domainId", "1")))
                .thenThrow(new MetadataSecurity.ForbiddenException("source denied"));
        assertThatThrownBy(edit.run::run).isInstanceOf(MetadataSecurity.ForbiddenException.class);
        verify(security, never()).require(eq(request), eq(type), isNull(), eq("create"), anyMap());
        verifyNoInteractions(edit.persisted);
    }

    @ParameterizedTest @ValueSource(strings = {"model", "metric", "dimension"})
    void sameDomainEditsKeepResourceScopedUpdateWithoutGlobalCreate(String type) {
        Edit edit = edit(type);
        edit.target.accept(1L);
        edit.run.run();
        verify(security).require(request, type, 7L, "update", Map.of("domainId", "1"));
        verify(security, never()).require(eq(request), eq(type), isNull(), eq("create"), anyMap());
        verify(edit.persisted).run();
    }

    @ParameterizedTest @ValueSource(strings = {"model", "metric", "dimension"})
    void authorizedTransferPreservesScopedTargetContext(String type) {
        Edit edit = edit(type);
        edit.target.accept(2L);
        edit.run.run();
        verify(security).require(request, type, null, "create", Map.of("domainId", "2"));
        verify(edit.persisted).run();
    }

    @ParameterizedTest @ValueSource(strings = {"model", "metric", "dimension"})
    void targetAuthorizationUnavailableFailsClosed(String type) {
        Edit edit = edit(type);
        edit.target.accept(2L);
        when(security.require(request, type, null, "create", Map.of("domainId", "2")))
                .thenThrow(new MetadataSecurity.PermissionServiceUnavailableException("unavailable"));
        assertThatThrownBy(edit.run::run).isInstanceOf(MetadataSecurity.PermissionServiceUnavailableException.class);
        verifyNoInteractions(edit.persisted);
    }

    private Edit edit(String type) {
        Runnable persisted = mock(Runnable.class);
        SemanticAssetReviewService reviews = mock(SemanticAssetReviewService.class);
        if ("model".equals(type)) {
            var service = mock(LogicalModelService.class);
            var existing = new LogicalModel(); existing.setBusinessDomainId(1L);
            var input = new LogicalModel();
            doAnswer(call -> {
                Consumer<LogicalModel> authorize = call.getArgument(2);
                authorize.accept(existing);
                persisted.run();
                return input;
            }).when(service).updateAuthorized(eq(7L), eq(input), any());
            var controller = new LogicalModelController(service, security, reviews);
            return new Edit(() -> controller.update(request, 7L, input), persisted, input::setBusinessDomainId);
        }
        if ("metric".equals(type)) {
            var service = mock(MetricDefinitionService.class);
            var existing = new MetricDefinition(); existing.setBusinessDomainId(1L);
            var input = new MetricDefinition();
            doAnswer(call -> {
                Consumer<MetricDefinition> authorize = call.getArgument(2);
                authorize.accept(existing);
                persisted.run();
                return input;
            }).when(service).updateAuthorized(eq(7L), eq(input), any());
            var controller = new MetricDefinitionController(service, security, reviews);
            return new Edit(() -> controller.update(request, 7L, input), persisted, input::setBusinessDomainId);
        }
        if ("dimension".equals(type)) {
            var service = mock(SemanticDimensionService.class);
            var existing = new SemanticDimension(); existing.setBusinessDomainId(1L);
            var input = new SemanticDimension();
            doAnswer(call -> {
                Consumer<SemanticDimension> authorize = call.getArgument(2);
                authorize.accept(existing);
                persisted.run();
                return input;
            }).when(service).updateAuthorized(eq(7L), eq(input), any());
            var controller = new SemanticDimensionController(service, security, reviews);
            return new Edit(() -> controller.update(request, 7L, input), persisted, input::setBusinessDomainId);
        }
        throw new IllegalArgumentException(type);
    }
}
