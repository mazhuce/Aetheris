package com.aetheris.metadata.controller;

import com.aetheris.metadata.dto.MetadataSyncRequest;
import com.aetheris.metadata.dto.MetadataSyncResult;
import com.aetheris.metadata.entity.BusinessDomain;
import com.aetheris.metadata.entity.DataSource;
import com.aetheris.metadata.entity.MetadataTable;
import com.aetheris.metadata.security.MetadataSecurity;
import com.aetheris.metadata.service.BusinessDomainService;
import com.aetheris.metadata.service.DataSourceService;
import com.aetheris.metadata.service.MetadataSyncService;
import com.aetheris.metadata.service.MetadataTableService;
import com.aetheris.metadata.service.WarehouseMapService;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class MetadataTableMutationPermissionsTest {
    private final MockHttpServletRequest request = new MockHttpServletRequest();
    private final MetadataTableService tables = mock(MetadataTableService.class);
    private final DataSourceService sources = mock(DataSourceService.class);
    private final MetadataSyncService sync = mock(MetadataSyncService.class);
    private final BusinessDomainService domains = mock(BusinessDomainService.class);
    private final MetadataSecurity security = mock(MetadataSecurity.class);
    private final MetadataTableController controller = new MetadataTableController(tables, sources, sync,
            mock(WarehouseMapService.class), domains, security);

    @Test
    void crossDomainUpdateChecksDestinationBeforeMutatingTable() {
        var input = table(2L, 5L);
        when(tables.getOne(any())).thenReturn(table(1L, 5L));
        when(security.require(request, "table", null, "create", Map.of("domainId", "2")))
                .thenThrow(new MetadataSecurity.ForbiddenException("target permission required"));

        assertThatThrownBy(() -> controller.update(request, 7L, input)).isInstanceOf(MetadataSecurity.ForbiddenException.class);

        var order = inOrder(tables, security);
        order.verify(tables).getOne(any());
        order.verify(security).require(request, "table", 7L, "update", Map.of("domainId", "1"));
        order.verify(security).require(request, "table", null, "create", Map.of("domainId", "2"));
        verify(tables, never()).updateById(any());
        verifyNoInteractions(domains, sources);
    }

    @Test
    void authorizedCrossDomainUpdateUsesPersistedDomainName() {
        var input = table(2L, 5L);
        var domain = new BusinessDomain();
        domain.setId(2L);
        domain.setDomainName("Training domain");
        domain.setStatus("active");
        when(domains.require(2L)).thenReturn(domain);
        when(tables.getOne(any())).thenReturn(table(1L, 5L));
        when(tables.updateById(input)).thenReturn(true);
        when(tables.getById(7L)).thenReturn(input);

        var response = controller.update(request, 7L, input);

        assertThat(response.getStatusCode().value()).isEqualTo(200);
        assertThat(response.getBody().getDomain()).isEqualTo("Training domain");
        assertThat(input.getUpdatedAt()).isNotNull();
        verifyNoInteractions(sources);
    }

    @Test
    void descriptorEditRetainsDomainAndDoesNotRequireDatasourceQuery() {
        var persisted = table(1L, 5L);
        persisted.setDomain("Original domain");
        var input = table(null, null);
        input.setTableComment("New description");
        when(tables.getOne(any())).thenReturn(persisted);
        when(tables.updateById(input)).thenReturn(true);
        when(tables.getById(7L)).thenReturn(input);

        assertThat(controller.update(request, 7L, input).getStatusCode().value()).isEqualTo(200);
        assertThat(input.getDomain()).isEqualTo("Original domain");
        verify(security, never()).require(request, "table", null, "create", Map.of("domainId", "1"));
        verifyNoInteractions(sources);
    }

    @Test
    void physicalRebindingRequiresAccessToTheDestinationDatasource() {
        var input = table(1L, 6L);
        when(tables.getOne(any())).thenReturn(table(1L, 5L));
        when(security.require(request, "datasource", 6L, "query", Map.of()))
                .thenThrow(new MetadataSecurity.ForbiddenException("datasource permission required"));

        assertThatThrownBy(() -> controller.update(request, 7L, input)).isInstanceOf(MetadataSecurity.ForbiddenException.class);
        verify(tables, never()).updateById(any());
        verifyNoInteractions(sources);
    }

    @Test
    void syncRequiresDatasourcePermissionBeforeLoadingOrConnecting() {
        when(security.require(request, "datasource", 5L, "query", Map.of()))
                .thenThrow(new MetadataSecurity.ForbiddenException("datasource permission required"));

        assertThatThrownBy(() -> controller.sync(request, new MetadataSyncRequest(5L, "training")))
                .isInstanceOf(MetadataSecurity.ForbiddenException.class);
        verifyNoInteractions(sources, sync);
    }

    @Test
    void permittedSyncKeepsItsNormalResponse() {
        var source = new DataSource();
        var result = new MetadataSyncResult("source", List.of("training"), 1, 1, 0, 0, 0, List.of());
        when(sources.getById(5L)).thenReturn(source);
        when(sync.sync(source, "training")).thenReturn(result);

        assertThat(controller.sync(request, new MetadataSyncRequest(5L, "training")).getBody()).isSameAs(result);
        var order = inOrder(security, sources, sync);
        order.verify(security).require(request, "table", null, "update", Map.of());
        order.verify(security).require(request, "datasource", 5L, "query", Map.of());
        order.verify(sources).getById(5L);
        order.verify(sync).sync(source, "training");
    }

    private static MetadataTable table(Long domain, Long source) {
        var table = new MetadataTable();
        table.setId(7L);
        table.setBusinessDomainId(domain);
        table.setDatasourceId(source);
        table.setDatasourceName("source");
        table.setSchemaName("training");
        table.setTableName("orders");
        return table;
    }
}
