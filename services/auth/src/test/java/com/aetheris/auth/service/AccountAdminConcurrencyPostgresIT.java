package com.aetheris.auth.service;

import com.aetheris.auth.controller.AuthUserAdminController;
import com.aetheris.auth.dto.UpdateAuthUserRequest;
import com.aetheris.auth.entity.AuthUser;
import com.aetheris.auth.mapper.AuthUserMapper;
import com.aetheris.auth.service.impl.AuthUserServiceImpl;
import com.baomidou.mybatisplus.core.conditions.Wrapper;
import org.apache.ibatis.annotations.Select;
import org.junit.jupiter.api.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** Opt-in disposable loopback PostgreSQL; only an owned random schema is created/deleted. */
class AccountAdminConcurrencyPostgresIT {
    @Test
    @SuppressWarnings({"rawtypes", "unchecked"})
    void twoAccountMutationsSerializeCountAndKeepOneActiveAdministrator() throws Exception {
        String url = System.getenv("AETHERIS_BROWSER_FAMILY_URL");
        String marker = System.getenv("AETHERIS_BROWSER_FAMILY_RUN");
        if (url == null || !url.matches("jdbc:postgresql://127\\.0\\.0\\.1:[0-9]+/aetheris_api_key_audit")
                || marker == null || !marker.matches("[a-f0-9]{32}")
                || !marker.equals(System.getProperty("aetheris.browser.family.audit"))) {
            throw new IllegalStateException("Requires owned loopback PostgreSQL and exact audit marker");
        }
        var dataSource = new DriverManagerDataSource(url, "aetheris_auth", System.getenv("AETHERIS_BROWSER_FAMILY_PASSWORD"));
        var jdbc = new JdbcTemplate(dataSource);
        String schema = "account_contract_" + UUID.randomUUID().toString().replace("-", "");
        jdbc.execute("CREATE SCHEMA " + schema);
        try {
            jdbc.execute("CREATE TABLE " + schema + ".accounts(id BIGINT PRIMARY KEY, username TEXT, role TEXT, status TEXT, access_version BIGINT)");
            jdbc.update("INSERT INTO " + schema + ".accounts VALUES (1,'first','admin','active',0),(2,'second','admin','active',0)");
            var tx = new TransactionTemplate(new DataSourceTransactionManager(dataSource));
            tx.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
            var mapper = mock(AuthUserMapper.class);
            String lockSql = AuthUserMapper.class.getMethod("lockAccountMutations").getAnnotation(Select.class).value()[0];
            when(mapper.lockAccountMutations()).thenAnswer(call -> jdbc.queryForObject(lockSql, Integer.class));
            var lockingService = new AuthUserServiceImpl();
            ReflectionTestUtils.setField(lockingService, "baseMapper", mapper);
            var users = mock(AuthUserService.class);
            var countEntered = new CountDownLatch(1);
            var releaseFirst = new CountDownLatch(1);
            var secondLockAttempted = new CountDownLatch(1);
            var locks = new AtomicInteger();
            var counts = new AtomicInteger();
            doAnswer(call -> {
                if (locks.incrementAndGet() == 2) secondLockAttempted.countDown();
                lockingService.lockAccountMutations();
                return null;
            }).when(users).lockAccountMutations();
            when(users.getById(anyLong())).thenAnswer(call -> {
                Long id = call.getArgument(0);
                return jdbc.queryForObject(
                    "SELECT * FROM " + schema + ".accounts WHERE id=?", (row, index) -> {
                        var account = new AuthUser();
                        account.setId(row.getLong("id")); account.setUsername(row.getString("username"));
                        account.setRole(row.getString("role")); account.setStatus(row.getString("status"));
                        account.setAccessVersion(row.getLong("access_version")); return account;
                    }, id);
            });
            when(users.count(any(Wrapper.class))).thenAnswer(call -> {
                if (counts.incrementAndGet() == 1) {
                    countEntered.countDown();
                    assertTrue(releaseFirst.await(5, TimeUnit.SECONDS));
                }
                return jdbc.queryForObject("SELECT COUNT(*) FROM " + schema + ".accounts WHERE role='admin' AND status='active'", Long.class);
            });
            when(users.update(any(AuthUser.class), any(Wrapper.class))).thenAnswer(call -> {
                AuthUser account = call.getArgument(0);
                return jdbc.update("UPDATE " + schema + ".accounts SET role=?,status=?,access_version=access_version+1 WHERE id=? AND access_version=?",
                        account.getRole(), account.getStatus(), account.getId(), account.getAccessVersion()) == 1;
            });
            var first = new AuthUserAdminController(users, mock(PasswordEncoder.class), mock(AdminGuard.class));
            var second = new AuthUserAdminController(users, mock(PasswordEncoder.class), mock(AdminGuard.class));
            var disable = new UpdateAuthUserRequest(null, null, null, null, null, "disabled");
            try (var pool = Executors.newFixedThreadPool(2)) {
                var one = pool.submit(() -> tx.execute(status -> first.update(1L, "delegated-operator", null, disable)));
                try {
                    assertTrue(countEntered.await(5, TimeUnit.SECONDS));
                    var two = pool.submit(() -> tx.execute(status -> second.update(2L, "delegated-operator", null, disable)));
                    assertTrue(secondLockAttempted.await(5, TimeUnit.SECONDS));
                    assertThrows(TimeoutException.class, () -> two.get(200, TimeUnit.MILLISECONDS));
                    assertEquals(1, counts.get(), "second count must wait for first transaction commit");
                    releaseFirst.countDown();
                    assertEquals(HttpStatus.OK, one.get(5, TimeUnit.SECONDS).getStatusCode());
                    assertEquals(HttpStatus.CONFLICT, two.get(5, TimeUnit.SECONDS).getStatusCode());
                } finally { releaseFirst.countDown(); }
            }
            assertEquals(1L, jdbc.queryForObject("SELECT COUNT(*) FROM " + schema + ".accounts WHERE role='admin' AND status='active'", Long.class));
        } finally { jdbc.execute("DROP SCHEMA " + schema + " CASCADE"); }
    }
}
