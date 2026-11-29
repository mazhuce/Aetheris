package com.aetheris.auth.mapper;

import com.aetheris.auth.entity.AuthUser;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Mapper;

@Mapper
public interface AuthUserMapper extends BaseMapper<AuthUser> {
    /** A stable two-part namespace avoids collisions with other advisory-lock domains. */
    @org.apache.ibatis.annotations.Select("SELECT 1 FROM pg_advisory_xact_lock(1096111176, 1)")
    Integer lockAccountMutations();
}
