package com.aetheris.metadata.mapper;

import com.aetheris.metadata.entity.TableTag;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Select;

@Mapper
public interface TableTagMapper extends BaseMapper<TableTag> {
    @Select(value = """
            INSERT INTO metadata.table_tag (metadata_table_id, tag_name, created_by)
            VALUES (#{metadataTableId}, #{tagName}, #{createdBy})
            ON CONFLICT (metadata_table_id, tag_name) DO UPDATE SET tag_name = EXCLUDED.tag_name
            RETURNING id, metadata_table_id, tag_name, created_by, created_at
            """, affectData = true)
    @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
    TableTag putIfAbsent(TableTag tag);
}
