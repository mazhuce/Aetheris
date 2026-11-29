package com.aetheris.metadata.service;

import com.aetheris.metadata.dto.DataSourceSchemaDto;
import com.aetheris.metadata.dto.DataSourceTableDto;
import com.aetheris.metadata.dto.MetadataSyncResult;
import com.aetheris.metadata.entity.DataSource;
import com.aetheris.metadata.entity.MetadataTable;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

/**
 * 从数据源反向采集库表元数据，写入 metadata_table。
 *
 * <p>只读取目标库的元数据，不执行任何写操作。手工登记（source=manual）的记录不会被覆盖，
 * 采集期间目标库中已消失的表标记为 stale 而非物理删除，避免误删人工维护的信息。
 */
@Service
public class MetadataSyncService {

    private static final Logger log = LoggerFactory.getLogger(MetadataSyncService.class);
    private static final int MAX_SCHEMAS_PER_RUN = 50;
    private static final String SOURCE_AUTO = "auto";
    private static final String SOURCE_MANUAL = "manual";
    private static final String LAYER_SOURCE_AUTO = "auto";
    private static final String LAYER_SOURCE_MANUAL = "manual";

    private final JdbcService jdbcService;
    private final MetadataTableService metadataTableService;

    public MetadataSyncService(JdbcService jdbcService, MetadataTableService metadataTableService) {
        this.jdbcService = jdbcService;
        this.metadataTableService = metadataTableService;
    }

    /**
     * 采集指定数据源的元数据。
     *
     * @param dataSource 目标数据源
     * @param schemaName 指定库名；为空时采集该数据源下全部非系统库
     */
    @Transactional
    public MetadataSyncResult sync(DataSource dataSource, String schemaName) {
        List<String> schemas = resolveSchemas(dataSource, schemaName);
        List<String> failures = new ArrayList<>();
        Map<String, MetadataTable> existing = indexExisting(dataSource.getName(), Set.copyOf(schemas));
        Set<String> seen = new HashSet<>();
        Set<String> collisions = new java.util.LinkedHashSet<>();
        int scanned = 0;
        int created = 0;
        int updated = 0;
        int skipped = 0;

        for (String schema : schemas) {
            List<DataSourceTableDto> tables;
            try {
                tables = jdbcService.listTables(dataSource, schema);
            } catch (RuntimeException error) {
                log.warn("Metadata sync failed for datasource {}, category={}", dataSource.getId(), error.getClass().getSimpleName());
                failures.add(schema + "：无法读取库表清单");
                continue;
            }

            for (DataSourceTableDto table : tables) {
                if (!StringUtils.hasText(table.name())) {
                    continue;
                }
                scanned++;
                String key = identity(schema, table.name());
                seen.add(key);
                MetadataTable current = existing.get(key);

                if (current == null) {
                    metadataTableService.save(newRecord(dataSource, schema, table));
                    created++;
                } else if (current.getDatasourceId() != null && !current.getDatasourceId().equals(dataSource.getId())) {
                    collisions.add(schema);
                    skipped++;
                } else if (SOURCE_MANUAL.equals(current.getSource()) || current.getDatasourceId() == null) {
                    skipped++;
                } else if (applyDiscovery(current, dataSource, schema, table)) {
                    updated++;
                } else {
                    skipped++;
                }
            }
        }

        collisions.forEach(schema -> failures.add(schema + "：存在同名数据源的表记录，已保留原归属"));
        int removed = failures.isEmpty() ? markStale(dataSource.getId(), existing, seen) : 0;
        return new MetadataSyncResult(
                dataSource.getName(), schemas, scanned, created, updated, removed, skipped, failures);
    }

    private List<String> resolveSchemas(DataSource dataSource, String schemaName) {
        if (StringUtils.hasText(schemaName)) {
            return List.of(schemaName.trim());
        }
        List<String> discovered = jdbcService.listSchemas(dataSource).stream()
                .map(DataSourceSchemaDto::name)
                .filter(StringUtils::hasText)
                .distinct()
                .limit(MAX_SCHEMAS_PER_RUN)
                .toList();
        if (discovered.isEmpty()) {
            throw new IllegalStateException("目标数据源未发现可采集的库/Schema");
        }
        return discovered;
    }

    private Map<String, MetadataTable> indexExisting(String datasourceName, Set<String> schemas) {
        Map<String, MetadataTable> index = new HashMap<>();
        for (MetadataTable table : metadataTableService.list(
                new LambdaQueryWrapper<MetadataTable>()
                        .eq(MetadataTable::getDatasourceName, datasourceName)
                        .in(MetadataTable::getSchemaName, schemas))) {
            if (schemas.contains(table.getSchemaName())) {
                index.put(identity(table.getSchemaName(), table.getTableName()), table);
            }
        }
        return index;
    }

    /** 目标库中已不存在的自动采集记录标记为 stale，保留手工登记。 */
    private int markStale(Long datasourceId, Map<String, MetadataTable> existing, Set<String> seen) {
        int removed = 0;
        for (Map.Entry<String, MetadataTable> entry : existing.entrySet()) {
            MetadataTable table = entry.getValue();
            if (seen.contains(entry.getKey())
                    || !Objects.equals(datasourceId, table.getDatasourceId())
                    || !SOURCE_AUTO.equals(table.getSource())
                    || "stale".equals(table.getStatus())) {
                continue;
            }
            var change = new MetadataTable();
            change.setStatus("stale");
            change.setUpdatedAt(OffsetDateTime.now());
            if (metadataTableService.update(change, currentBinding(table))) removed++;
        }
        return removed;
    }

    private MetadataTable newRecord(DataSource dataSource, String schema, DataSourceTableDto table) {
        MetadataTable record = new MetadataTable();
        record.setDatasourceId(dataSource.getId());
        record.setDatasourceName(dataSource.getName());
        record.setSchemaName(schema);
        record.setTableName(table.name());
        record.setTableComment(table.remarks());
        record.setTableType(table.type());
        record.setColumnCount(countColumns(dataSource, schema, table.name()));
        record.setSource(SOURCE_AUTO);
        record.setStatus("active");
        record.setLayer(WarehouseLayerResolver.resolve(schema, table.name()));
        record.setLayerSource(LAYER_SOURCE_AUTO);
        record.setSyncedAt(OffsetDateTime.now());
        return record;
    }

    private boolean applyDiscovery(
            MetadataTable current, DataSource dataSource, String schema, DataSourceTableDto table) {
        var change = new MetadataTable();
        change.setTableType(table.type());
        change.setColumnCount(countColumns(dataSource, schema, table.name()));
        change.setStatus("active");
        change.setSyncedAt(OffsetDateTime.now());
        change.setUpdatedAt(OffsetDateTime.now());
        var match = currentBinding(current);
        // 层级被人工指定过就不再覆盖，与 source 区分手工/自动的取舍逻辑一致。
        if (!LAYER_SOURCE_MANUAL.equals(current.getLayerSource())) {
            change.setLayer(WarehouseLayerResolver.resolve(schema, table.name()));
            change.setLayerSource(LAYER_SOURCE_AUTO);
            if (current.getLayerSource() == null) match.isNull(MetadataTable::getLayerSource);
            else match.eq(MetadataTable::getLayerSource, current.getLayerSource());
        }
        // 目标库无注释时保留既有说明，避免采集清空人工补充的内容。
        if (StringUtils.hasText(table.remarks())) {
            change.setTableComment(table.remarks());
        }
        return metadataTableService.update(change, match);
    }

    private LambdaUpdateWrapper<MetadataTable> currentBinding(MetadataTable current) {
        return new LambdaUpdateWrapper<MetadataTable>()
                .eq(MetadataTable::getId, current.getId())
                .eq(MetadataTable::getDatasourceId, current.getDatasourceId())
                .eq(MetadataTable::getDatasourceName, current.getDatasourceName())
                .eq(MetadataTable::getSchemaName, current.getSchemaName())
                .eq(MetadataTable::getTableName, current.getTableName())
                .eq(MetadataTable::getSource, SOURCE_AUTO)
                .eq(MetadataTable::getUpdatedAt, current.getUpdatedAt());
    }

    /** 字段数属于附加信息，单表失败不应中断整轮采集。 */
    private Integer countColumns(DataSource dataSource, String schema, String table) {
        try {
            return jdbcService.listColumns(dataSource, schema, table).size();
        } catch (RuntimeException error) {
            log.debug("Column count unavailable for datasource {}, category={}", dataSource.getId(), error.getClass().getSimpleName());
            return null;
        }
    }

    private String identity(String schema, String table) {
        return (schema == null ? "" : schema) + " " + table;
    }
}
