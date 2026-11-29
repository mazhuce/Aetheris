package com.aetheris.metadata.service;

import com.aetheris.metadata.dto.DataSourceColumnDto;
import com.aetheris.metadata.entity.*;
import com.aetheris.metadata.mapper.LogicalModelMapper;
import com.aetheris.metadata.mapper.SemanticDimensionMapper;
import com.aetheris.metadata.security.MetadataSecurity;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import java.util.List;
import java.util.function.Consumer;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class SemanticValidationSnapshotRegressionTest {
    private final MetadataTableService tables = mock(MetadataTableService.class);
    private final BusinessDomainService domains = mock(BusinessDomainService.class);
    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final LogicalModelMapper models = mock(LogicalModelMapper.class);
    private final SemanticDimensionMapper dimensions = mock(SemanticDimensionMapper.class);
    private final DataSourceService sources = mock(DataSourceService.class);
    private final JdbcService sourceJdbc = mock(JdbcService.class);
    private final LogicalModelService modelService = new LogicalModelService(models, tables, domains, new ObjectMapper(), jdbc);
    private final SemanticDimensionService dimensionService = new SemanticDimensionService(dimensions,tables,sources,domains,sourceJdbc,jdbc,new ObjectMapper());

    @Test void modelValidatesTheAuthorizedSnapshotAndChecksEachReferencedTable() {
        var asset = model(); var table = table();
        when(tables.getById(11L)).thenReturn(table);
        Consumer<MetadataTable> authorize = mock(Consumer.class);
        assertThat(modelService.validateAuthorized(asset,authorize)).containsEntry("valid",true).containsEntry("entities",1);
        verify(authorize).accept(same(table));
        verifyNoInteractions(models);
        verify(tables,times(1)).getById(11L);
    }

    @Test void deniedModelTableDoesNotReturnValidationOrPersistPublication() {
        var table = table(); table.setStatus("stale");
        when(tables.getById(11L)).thenReturn(table);
        Consumer<MetadataTable> denied = value -> { throw new MetadataSecurity.ForbiddenException("denied"); };
        assertThatThrownBy(() -> modelService.validateAuthorized(model(),denied)).isInstanceOf(MetadataSecurity.ForbiddenException.class);
        assertThatThrownBy(() -> modelService.publishAuthorized(model(),"editor",denied)).isInstanceOf(MetadataSecurity.ForbiddenException.class);
        verifyNoInteractions(models,jdbc);
    }

    @Test void deniedDimensionTablePreventsDatasourceLookupAndLiveColumnQueries() {
        when(tables.getById(11L)).thenReturn(table());
        Consumer<MetadataTable> denied = value -> { throw new MetadataSecurity.PermissionServiceUnavailableException("unavailable"); };
        assertThatThrownBy(() -> dimensionService.validateAuthorized(dimension(),denied))
                .isInstanceOf(MetadataSecurity.PermissionServiceUnavailableException.class);
        assertThatThrownBy(() -> dimensionService.publishAuthorized(dimension(),"editor",denied))
                .isInstanceOf(MetadataSecurity.PermissionServiceUnavailableException.class);
        verifyNoInteractions(sources,sourceJdbc,dimensions,jdbc);
    }

    @Test void dimensionQueriesOnlyTheAuthorizedTableSnapshotAfterPermissionCheck() {
        var table = table(); var source = new DataSource();
        when(tables.getById(11L)).thenReturn(table);
        when(sources.getById(13L)).thenReturn(source);
        when(sourceJdbc.listColumns(source,"sales","orders"))
                .thenReturn(List.of(new DataSourceColumnDto("region","varchar",null,true,1,null)));
        Consumer<MetadataTable> authorize = mock(Consumer.class);
        assertThat(dimensionService.validateAuthorized(dimension(),authorize)).containsEntry("valid",true);
        var order = inOrder(authorize,sources,sourceJdbc);
        order.verify(authorize).accept(same(table));
        order.verify(sources).getById(13L);
        order.verify(sourceJdbc).listColumns(source,"sales","orders");
        verifyNoInteractions(dimensions);
        verify(tables,times(1)).getById(11L);
    }

    private static MetadataTable table() {
        var table = new MetadataTable();table.setId(11L);table.setBusinessDomainId(12L);table.setDatasourceId(13L);
        table.setStatus("active");table.setSchemaName("sales");table.setTableName("orders");return table;
    }
    private static LogicalModel model() {
        var model = new LogicalModel();model.setId(7L);model.setStatus("draft");model.setVersion(1);model.setModelType("relational");
        model.setEntitiesJson("{\"entities\":[{\"code\":\"ORDERS\",\"name\":\"Orders\",\"tableId\":11}],\"relations\":[]}");return model;
    }
    private static SemanticDimension dimension() {
        var dimension = new SemanticDimension();dimension.setId(7L);dimension.setStatus("draft");dimension.setVersion(1);
        dimension.setMetadataTableId(11L);dimension.setColumnName("region");return dimension;
    }
}
