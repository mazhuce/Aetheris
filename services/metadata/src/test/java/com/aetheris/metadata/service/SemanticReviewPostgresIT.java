package com.aetheris.metadata.service;

import com.aetheris.metadata.controller.LogicalModelController;
import com.aetheris.metadata.controller.SemanticAssetReviewController;
import com.aetheris.metadata.entity.LogicalModel;
import com.aetheris.metadata.mapper.BusinessDomainMapper;
import com.aetheris.metadata.mapper.LogicalModelMapper;
import com.aetheris.metadata.mapper.SemanticAssetReviewMapper;
import com.aetheris.metadata.security.AetherisIdentity;
import com.aetheris.metadata.security.MetadataSecurity;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.extension.spring.MybatisSqlSessionFactoryBean;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.mybatis.spring.SqlSessionTemplate;
import org.springframework.aop.framework.ProxyFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.transaction.annotation.AnnotationTransactionAttributeSource;
import org.springframework.transaction.interceptor.TransactionInterceptor;

import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@EnabledIfEnvironmentVariable(named = "AETHERIS_SANDBOX_TEST_JDBC",
        matches = "^jdbc:postgresql://127\\.0\\.0\\.1:[0-9]+/aetheris_sandbox_iteration$")
class SemanticReviewPostgresIT {
    @Test
    void approvalTracksDraftAndPublishCommitsWithReviewState() throws Exception {
        var source = new DriverManagerDataSource(System.getenv("AETHERIS_SANDBOX_TEST_JDBC"), "sandbox_fixture",
                System.getenv().getOrDefault("AETHERIS_SANDBOX_TEST_PASSWORD", ""));
        var jdbc = new JdbcTemplate(source);
        assertThat(jdbc.queryForObject("SELECT to_regnamespace('metadata') IS NULL", Boolean.class)).isTrue();
        Flyway.configure().dataSource(source).schemas("metadata").target("14").load().migrate();
        var config = new MybatisConfiguration();
        config.setMapUnderscoreToCamelCase(true);
        config.addMapper(LogicalModelMapper.class);
        config.addMapper(BusinessDomainMapper.class);
        config.addMapper(SemanticAssetReviewMapper.class);
        var factory = new MybatisSqlSessionFactoryBean();
        factory.setDataSource(source);
        factory.setConfiguration(config);
        var session = new SqlSessionTemplate(factory.getObject());
        var manager = new DataSourceTransactionManager(source);
        var domains = new BusinessDomainService(session.getMapper(BusinessDomainMapper.class), jdbc);
        var models = transactional(new LogicalModelService(session.getMapper(LogicalModelMapper.class),
                mock(MetadataTableService.class), domains, new ObjectMapper(), jdbc), manager);
        var reviewTarget = spy(new SemanticAssetReviewService(session.getMapper(SemanticAssetReviewMapper.class), jdbc));
        var reviews = transactional(reviewTarget, manager);

        var writer = new MockHttpServletRequest();
        var reviewer = new MockHttpServletRequest();
        var security = mock(MetadataSecurity.class);
        when(security.require(eq(writer), eq("model"), any(), anyString(), anyMap()))
                .thenReturn(new AetherisIdentity(1L, "writer"));
        when(security.require(eq(reviewer), eq("model"), any(), anyString(), anyMap()))
                .thenReturn(new AetherisIdentity(2L, "reviewer"));
        when(security.requireIdentity(reviewer)).thenReturn(new AetherisIdentity(2L, "reviewer"));
        when(security.visibilityStrict(reviewer, "model", "publish"))
                .thenReturn(new MetadataSecurity.Scope(MetadataSecurity.ScopeMode.OPAQUE, List.of()));
        var modelApi = new LogicalModelController(models, security, reviews);
        var reviewApi = new SemanticAssetReviewController(reviews, security, null, null, models);
        var submission = new SemanticAssetReviewController.ReviewRequest("Ordinary model change", null, null);
        var decision = new SemanticAssetReviewController.ReviewDecision("Reviewed model definition");

        Long modelId = modelApi.create(writer, draft("Initial draft")).getId();
        var old = reviewApi.submit(writer, "logical_model", modelId, submission);
        reviewApi.approve(reviewer, old.getId(), decision);
        modelApi.update(writer, modelId, draft("Updated draft"));
        assertThat(reviews.require(old.getId()).getStatus()).isEqualTo("withdrawn");
        assertThatThrownBy(() -> modelApi.publish(reviewer, modelId)).isInstanceOf(IllegalStateException.class);

        var current = reviewApi.submit(writer, "logical_model", modelId, submission);
        when(security.allowedIdsStrict(eq("reviewer"), eq("model"), eq("publish"), anyMap())).thenReturn(Set.of(modelId));
        assertThat(reviewApi.list(reviewer, "logical_model", null)).extracting(review -> review.getId())
                .containsExactly(current.getId());
        reviewApi.approve(reviewer, current.getId(), decision);
        doThrow(new IllegalStateException("Fixture review write failure")).doCallRealMethod()
                .when(reviewTarget).markPublished(current.getId());
        assertThatThrownBy(() -> modelApi.publish(reviewer, modelId)).hasMessage("Fixture review write failure");
        assertThat(models.require(modelId).getStatus()).isEqualTo("draft");
        assertThat(models.versions(modelId)).isEmpty();
        assertThat(reviews.require(current.getId()).getStatus()).isEqualTo("approved");

        assertThat(modelApi.publish(reviewer, modelId).getStatus()).isEqualTo("published");
        assertThat(reviews.require(current.getId()).getStatus()).isEqualTo("published");
        assertThat(models.versions(modelId)).hasSize(1);
        modelApi.newVersion(writer, modelId);
        var next = draft("Future draft");
        next.setOwner("temporary owner");
        next.setBusinessDomainId(jdbc.queryForObject("""
                INSERT INTO metadata.business_domain (domain_code, domain_name) VALUES ('REVIEW_QA', 'Review QA') RETURNING id
                """, Long.class));
        modelApi.update(writer, modelId, next);
        var restored = modelApi.discardDraft(writer, modelId);
        assertThat(restored.getBusinessDomainId()).isNull();
        assertThat(restored.getOwner()).isNull();
        assertThat(modelApi.deprecate(reviewer, modelId).getPublishedVersion()).isNull();
        assertThat(modelApi.newVersion(writer, modelId).getPublishedVersion()).isNull();
    }

    private static LogicalModel draft(String name) {
        var model = new LogicalModel();
        model.setModelCode("REVIEW_QA");
        model.setModelName(name);
        model.setModelType("conceptual");
        model.setEntitiesJson("""
                {"entities":[{"code":"ORDERS","name":"Training orders"}],"relations":[]}
                """);
        return model;
    }

    @SuppressWarnings("unchecked")
    private static <T> T transactional(T target, DataSourceTransactionManager manager) {
        var proxy = new ProxyFactory(target);
        proxy.setProxyTargetClass(true);
        var advice = new TransactionInterceptor();
        advice.setTransactionManager(manager);
        advice.setTransactionAttributeSource(new AnnotationTransactionAttributeSource());
        proxy.addAdvice(advice);
        return (T) proxy.getProxy();
    }
}
