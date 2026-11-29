package com.aetheris.auth.service;

import com.aetheris.auth.entity.AuthUser;
import com.baomidou.mybatisplus.extension.service.IService;

import java.util.Optional;

public interface AuthUserService extends IService<AuthUser> {

    /** Serialize account administration in the caller's database transaction, before any reads. */
    void lockAccountMutations();

    Optional<AuthUser> findByUsername(String username);
}
