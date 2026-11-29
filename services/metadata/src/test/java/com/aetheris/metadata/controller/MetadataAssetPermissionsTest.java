package com.aetheris.metadata.controller;

import com.aetheris.metadata.entity.MetadataTable;
import com.aetheris.metadata.entity.TableTag;
import com.aetheris.metadata.security.AetherisIdentity;
import com.aetheris.metadata.security.AuthPermissionClient;
import com.aetheris.metadata.security.MetadataSecurity;
import com.aetheris.metadata.service.FieldLineageService;
import com.aetheris.metadata.service.LineageParseService;
import com.aetheris.metadata.service.LineageRelationService;
import com.aetheris.metadata.service.MetadataTableService;
import com.aetheris.metadata.service.TableTagService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class MetadataAssetPermissionsTest {
    private final MockHttpServletRequest request = new MockHttpServletRequest();
    private final AuthPermissionClient permissions = mock(AuthPermissionClient.class);
    private final MetadataSecurity security = spy(new MetadataSecurity(permissions));
    private final MetadataTableService tables = mock(MetadataTableService.class);
    private final TableTagService tags = mock(TableTagService.class);
    private final TableTagController controller = new TableTagController(tags, tables, security);

    @BeforeEach
    void identity() {
        doReturn(new AetherisIdentity(17L, "learner")).when(security).requireIdentity(request);
    }

    @Test
    void groupsCountOnlyTablesTheCallerCanView() {
        var visible = tag(11L, 1L);
        var restricted = tag(12L, 2L);
        var orphan = tag(13L, 3L);
        when(permissions.visibilityStrict("learner", "table", "view"))
                .thenReturn(new AuthPermissionClient.Visibility("OPAQUE", List.of()));
        when(tags.listAll()).thenReturn(List.of(visible, restricted, orphan));
        when(tables.listByIds(Set.of(1L, 2L, 3L)))
                .thenReturn(List.of(table(1L, 7L, "training_one"), table(2L, 8L, "training_two")));
        when(permissions.checkBatchStrict("learner", "table", "view", Map.of(
                1L, Map.of("domainId", "7"), 2L, Map.of("domainId", "8")))).thenReturn(Set.of(1L));
        when(tags.groupByName(List.of(visible))).thenReturn(Map.of("sample", List.of(visible)));

        var result = controller.groups(request);

        assertThat(result).hasSize(1);
        assertThat(result.getFirst()).containsEntry("tableCount", 1);
        assertThat(result.getFirst().get("tables").toString()).contains("training_one").doesNotContain("training_two");
        verify(tags).groupByName(List.of(visible));
    }

    @Test
    void authorityOutageDoesNotReturnAnEmptySuccessfulTagList() {
        when(permissions.visibilityStrict("learner", "table", "view"))
                .thenThrow(new MetadataSecurity.PermissionServiceUnavailableException("unavailable"));

        assertThatThrownBy(() -> controller.groups(request))
                .isInstanceOf(MetadataSecurity.PermissionServiceUnavailableException.class);
        verifyNoInteractions(tags, tables);
    }

    @Test
    void tagRemovalRequiresCurrentTableUpdatePermissionEvenForCreator() {
        when(tags.getById(11L)).thenReturn(tag(11L, 1L));
        when(tables.getById(1L)).thenReturn(table(1L, 7L, "training_one"));
        when(permissions.check("learner", "table", 1L, "update", Map.of("domainId", "7")))
                .thenReturn(new AuthPermissionClient.Access(false, "denied", true))
                .thenReturn(new AuthPermissionClient.Access(true, "allowed", true));

        assertThatThrownBy(() -> controller.remove(request, 11L)).isInstanceOf(MetadataSecurity.ForbiddenException.class);
        verify(tags, never()).remove(11L);

        when(tags.remove(11L)).thenReturn(true);
        assertThat(controller.remove(request, 11L).getStatusCode().value()).isEqualTo(204);
    }

    @Test
    void legacyLineageReadsRequireFullTableVisibilityBeforeStorageAccess() {
        var edges = mock(LineageRelationService.class);
        var fields = mock(FieldLineageService.class);
        var lineage = new LineageRelationController(edges, mock(LineageParseService.class), security);
        var fieldLineage = new FieldLineageController(fields, security);
        when(permissions.visibilityStrict("learner", "table", "view"))
                .thenReturn(new AuthPermissionClient.Visibility("IDS", List.of(7L)));

        assertThatThrownBy(() -> lineage.list(request)).isInstanceOf(MetadataSecurity.ForbiddenException.class);
        assertThatThrownBy(() -> lineage.getById(request, 1L)).isInstanceOf(MetadataSecurity.ForbiddenException.class);
        assertThatThrownBy(() -> fieldLineage.list(request, "training_one", "date"))
                .isInstanceOf(MetadataSecurity.ForbiddenException.class);
        assertThatThrownBy(() -> fieldLineage.impact(request, "training_one", "date"))
                .isInstanceOf(MetadataSecurity.ForbiddenException.class);
        verifyNoInteractions(edges, fields);

        when(permissions.visibilityStrict("learner", "table", "view"))
                .thenReturn(new AuthPermissionClient.Visibility("ALL", List.of()));
        lineage.list(request);
        fieldLineage.impact(request, "training_one", "date");
        verify(edges).list();
        verify(fields).impact("training_one", "date");
    }

    private static MetadataTable table(long id, long domainId, String name) {
        var table = new MetadataTable();
        table.setId(id);
        table.setBusinessDomainId(domainId);
        table.setTableName(name);
        return table;
    }

    private static TableTag tag(long id, long tableId) {
        var tag = new TableTag();
        tag.setId(id);
        tag.setMetadataTableId(tableId);
        tag.setTagName("sample");
        tag.setCreatedBy("learner");
        return tag;
    }
}
