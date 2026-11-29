package com.aetheris.learning.sandbox;

import java.sql.Connection;
import java.sql.SQLException;

/** Share the same transaction lock between provisioning, grading and expiry cleanup. */
public final class SandboxDatabaseLock {
    private SandboxDatabaseLock() { }

    public static void acquire(Connection connection, String scope) throws SQLException {
        try (var statement = connection.prepareStatement(
                "SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(?, 0))")) {
            statement.setString(1, "learning.sandbox." + scope);
            statement.execute();
        }
    }
}
