package com.aetheris.auth.service;

import com.aetheris.auth.service.impl.AuthUserServiceImpl;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.assertThrows;

class AccountMutationLockTest {
    @Test void refusesLockOutsideAnActualDatabaseTransaction() {
        assertThrows(IllegalStateException.class, () -> new AuthUserServiceImpl().lockAccountMutations());
    }
}
