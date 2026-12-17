package com.aetheris.learning.grading;

import java.sql.Connection;
import java.sql.SQLException;
import java.util.Arrays;
import java.util.List;

/** 每个阶段仅允许读取一个固定输入。另用不同的订单和门店检查查询能否复跑。 */
public enum GmvStage {
    CLEAN("gmv_raw",
            "dt date, order_id bigint, shop_id bigint, quantity integer, unit_price numeric(12,2), is_deleted boolean, updated_at timestamp",
            "?::date, ?::bigint, ?::bigint, ?::integer, ?::numeric, ?::boolean, ?::timestamp",
            """
            SELECT dt, order_id, shop_id, quantity * unit_price AS amount
              FROM (SELECT DISTINCT ON (order_id) * FROM gmv_raw ORDER BY order_id, updated_at DESC) latest
             WHERE NOT is_deleted AND quantity > 0
            """,
            "先按订单号保留 updated_at 最新的一行，再排除已删除、数量不为正的订单。金额按数量乘单价计算。",
            List.of(
                    List.of("2026-08-01", "1201", "9002", "4", "15.25", "false", "2026-08-01 11:00"),
                    List.of("2026-08-01", "1201", "9002", "2", "15.25", "false", "2026-08-01 11:10"),
                    List.of("2026-08-01", "1202", "9001", "1", "32", "false", "2026-08-01 10:10"),
                    List.of("2026-08-01", "1202", "9001", "1", "32", "true", "2026-08-01 10:30"),
                    List.of("2026-08-01", "1203", "9002", "0", "35", "false", "2026-08-01 12:30"))),
    MULTI_CLEAN("gmv_raw",
            "dt date, order_id bigint, shop_id bigint, quantity integer, unit_price numeric(12,2), is_deleted boolean, updated_at timestamp, event_id bigint",
            "?::date, ?::bigint, ?::bigint, ?::integer, ?::numeric, ?::boolean, ?::timestamp, ?::bigint",
            """
            SELECT dt, order_id, shop_id, quantity * unit_price AS amount
              FROM (SELECT DISTINCT ON (order_id) * FROM gmv_raw
                     ORDER BY order_id, updated_at DESC, event_id DESC) latest
             WHERE NOT is_deleted AND quantity > 0
            """,
            "先按 updated_at 降序，再按 event_id 降序选每单第一行，最后检查删除和数量。保留门店为空的有效订单。",
            List.of(
                    List.of("2026-08-04", "3001", "9004", "2", "31", "false", "2026-08-05 01:00", "210"),
                    List.of("2026-08-04", "3001", "9004", "1", "31", "false", "2026-08-05 01:00", "201"),
                    List.of("2026-08-04", "3002", "9005", "1", "16", "false", "2026-08-04 15:30", "203"),
                    List.of("2026-08-04", "3002", "9005", "1", "16", "true", "2026-08-04 15:30", "204"),
                    Arrays.asList("2026-08-05", "3003", null, "2", "8.55", "false", "2026-08-05 08:00", "205"),
                    List.of("2026-08-05", "3004", "9005", "-1", "14", "false", "2026-08-05 09:00", "206"))),
    STORE("gmv_clean",
            "dt date, order_id bigint, shop_id bigint, amount numeric(20,2)",
            "?::date, ?::bigint, ?::bigint, ?::numeric",
            "SELECT dt, shop_id, count(*) AS order_count, sum(amount) AS gmv FROM gmv_clean GROUP BY dt, shop_id",
            "按 dt 和 shop_id 分组，统计每家门店的订单数并对 amount 求和。",
            List.of(List.of("2026-08-01", "1301", "9001", "31.5"),
                    List.of("2026-08-01", "1302", "9001", "46"),
                    List.of("2026-08-01", "1303", "9002", "11.2"))),
    MULTI_STORE(STORE, "按 dt 和 shop_id 分组。每天的空门店单独成组，用 COUNT(*) 统计这一组的订单。",
            List.of(List.of("2026-08-04", "3001", "9004", "62"),
                    Arrays.asList("2026-08-05", "3003", null, "17.1"),
                    List.of("2026-08-05", "3005", "9004", "9"),
                    List.of("2026-08-05", "3006", "9004", "10"))),
    DAILY("gmv_store",
            "dt date, shop_id bigint, order_count bigint, gmv numeric(20,2)",
            "?::date, ?::bigint, ?::bigint, ?::numeric",
            "SELECT dt, sum(order_count) AS order_count, sum(gmv) AS gmv FROM gmv_store GROUP BY dt",
            "按 dt 汇总各门店的 order_count 和 gmv。门店行数不能代表订单数。",
            List.of(List.of("2026-08-01", "9001", "2", "77.5"),
                    List.of("2026-08-01", "9002", "1", "11.2"))),
    MULTI_DAILY(DAILY, "按 dt 分别汇总 order_count 和 gmv，别漏掉门店为空的分组。",
            List.of(List.of("2026-08-04", "9004", "1", "62"),
                    Arrays.asList("2026-08-05", null, "1", "17.1"),
                    List.of("2026-08-05", "9004", "2", "19")));

    final String table;
    private final String fields;
    private final String placeholders;
    final String reference;
    public final String hint;
    public final List<List<String>> probe;

    GmvStage(GmvStage base, String hint, List<List<String>> probe) {
        this(base.table, base.fields, base.placeholders, base.reference, hint, probe);
    }

    GmvStage(String table, String fields, String placeholders, String reference,
             String hint, List<List<String>> probe) {
        this.table = table;
        this.fields = fields;
        this.placeholders = placeholders;
        this.reference = reference;
        this.hint = hint;
        this.probe = probe;
    }

    // 在切换沙箱角色之前只执行固定 DDL 和参数化数据装载，事务结束时连同授权一并回滚。
    void prepare(Connection connection, String schema, List<List<String>> rows) throws SQLException {
        String name = schema + "." + table;
        try (var statement = connection.createStatement()) {
            statement.execute("CREATE SCHEMA IF NOT EXISTS " + schema);
            statement.execute("CREATE TABLE " + name + " (" + fields + ")");
        }
        try (var insert = connection.prepareStatement("INSERT INTO " + name + " VALUES (" + placeholders + ")")) {
            for (var row : rows) {
                for (int i = 0; i < row.size(); i++) insert.setString(i + 1, row.get(i));
                insert.addBatch();
            }
            insert.executeBatch();
        }
    }
}
