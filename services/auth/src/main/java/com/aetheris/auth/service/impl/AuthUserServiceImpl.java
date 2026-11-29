package com.aetheris.auth.service.impl;

import com.aetheris.auth.entity.AuthUser;
import com.aetheris.auth.mapper.AuthUserMapper;
import com.aetheris.auth.service.AuthUserService;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import org.springframework.stereotype.Service;

import java.util.Optional;

@Service
public class AuthUserServiceImpl extends ServiceImpl<AuthUserMapper, AuthUser>
        implements AuthUserService {

    @Override
    @org.springframework.transaction.annotation.Transactional(propagation = org.springframework.transaction.annotation.Propagation.MANDATORY)
    public void lockAccountMutations() {
        // Never silently take a transaction lock that autocommit would immediately release.
        if (!org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive()) {
            throw new IllegalStateException("Account administration requires a database transaction");
        }
        if (!Integer.valueOf(1).equals(baseMapper.lockAccountMutations())) {
            throw new IllegalStateException("Account administration lock unavailable");
        }
    }

    @Override
    public Optional<AuthUser> findByUsername(String username) {
        return Optional.ofNullable(getOne(
                new LambdaQueryWrapper<AuthUser>().eq(AuthUser::getUsername, username)));
    }
}
