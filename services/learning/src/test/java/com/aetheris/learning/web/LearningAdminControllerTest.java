package com.aetheris.learning.web;

import com.aetheris.learning.config.LearningProperties;
import com.aetheris.learning.repository.LearningRepository;
import com.aetheris.learning.security.CurrentUser;
import com.aetheris.learning.service.LearningAdminService;
import com.aetheris.security.protocol.authorization.AuthProtocolClient;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.web.server.ResponseStatusException;

import java.util.Map;
import java.util.concurrent.CompletableFuture;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.http.HttpStatus.FORBIDDEN;

class LearningAdminControllerTest {
    @Test
    void checksTheSignedUsersManagementPermissionInsteadOfMatchingTheirName() {
        var repository = mock(LearningRepository.class);
        var authorization = mock(AuthProtocolClient.class);
        var beans = new StaticListableBeanFactory();
        beans.addBean("authorization", authorization);
        var controller = new LearningAdminController(repository, mock(LearningAdminService.class),
                new LearningProperties(), beans.getBeanProvider(AuthProtocolClient.class));
        when(authorization.mayManage("manager-proof")).thenReturn(
                CompletableFuture.completedFuture(new AuthProtocolClient.Decision(true, null)));
        when(authorization.mayManage("viewer-proof")).thenReturn(
                CompletableFuture.completedFuture(new AuthProtocolClient.Decision(false, null)));
        when(repository.learningOpsOverview()).thenReturn(Map.of("publishedLabs", 48));

        assertEquals(48, controller.overview(new CurrentUser(410, "course-manager", "manager-proof")).get("publishedLabs"));
        var denied = assertThrows(ResponseStatusException.class,
                () -> controller.overview(new CurrentUser(411, "admin", "viewer-proof")));
        assertEquals(FORBIDDEN, denied.getStatusCode());
    }
}
