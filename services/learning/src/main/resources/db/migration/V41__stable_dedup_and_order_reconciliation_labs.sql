-- 独立合成样本用于练习版本选择和逐单对账，不修改既有练习的数据。
CREATE TABLE teach.order_update_events (
    event_id     BIGINT PRIMARY KEY,
    order_id     BIGINT NOT NULL,
    updated_at   TIMESTAMP NOT NULL,
    source_seq   INTEGER NOT NULL,
    order_amount NUMERIC(12, 2) NOT NULL,
    UNIQUE (order_id, updated_at, source_seq)
);

INSERT INTO teach.order_update_events (event_id, order_id, updated_at, source_seq, order_amount) VALUES
    (1, 1001, TIMESTAMP '2026-08-05 10:00:00', 1, 100),
    (2, 1001, TIMESTAMP '2026-08-05 10:00:00', 2, 120),
    (3, 1001, TIMESTAMP '2026-08-05 09:00:00', 9,  90),
    (4, 1002, TIMESTAMP '2026-08-05 11:00:00', 3,  80),
    (5, 1002, TIMESTAMP '2026-08-05 11:00:00', 2,  70),
    (6, 1003, TIMESTAMP '2026-08-05 08:00:00', 1,  60);

CREATE TABLE teach.recon_orders (
    order_id     BIGINT PRIMARY KEY,
    order_amount NUMERIC(12, 2) NOT NULL CHECK (order_amount > 0)
);

CREATE TABLE teach.recon_payments (
    payment_id BIGINT PRIMARY KEY,
    order_id   BIGINT NOT NULL,
    amount     NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    posted     BOOLEAN NOT NULL
);

CREATE TABLE teach.recon_refunds (
    refund_id BIGINT PRIMARY KEY,
    order_id  BIGINT NOT NULL,
    amount    NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    posted    BOOLEAN NOT NULL
);

INSERT INTO teach.recon_orders (order_id, order_amount) VALUES
    (2001, 100), (2002, 120), (2003, 70), (2004, 50), (2005, 90), (2007, 60);

-- 一张订单可对应多笔支付和退款。部分流水没有对应订单，用于练习异常定位。
INSERT INTO teach.recon_payments (payment_id, order_id, amount, posted) VALUES
    (1, 2001,  40, true), (2, 2001, 60, true), (3, 2001, 1000, false),
    (4, 2002,  70, true), (5, 2002, 30, true),
    (6, 2003,  70, true), (7, 2005, 30, true),
    (8, 2006,  45, true), (9, 2006,  5, false), (10, 2007, 60, true);

INSERT INTO teach.recon_refunds (refund_id, order_id, amount, posted) VALUES
    (1, 2001, 10, true), (2, 2001, 20, true), (3, 2002, 15, true),
    (4, 2003, 50, true), (5, 2003, 30, true), (6, 2005, 40, true),
    (7, 2007, 100, false), (8, 2008, 5, true);

INSERT INTO learning.dataset_manifest
    (code, version, table_name, row_count, checksum, license, source, pii_reviewed, note)
SELECT samples.table_name, 1, samples.table_name, samples.row_count, samples.checksum,
       'internal-training', 'synthetic', true, samples.note
FROM (
    SELECT 'teach.order_update_events' AS table_name, COUNT(*) AS row_count,
           md5(string_agg(t::text, '|' ORDER BY t::text)) AS checksum,
           '订单同步版本，包含并列更新时间和历史高序号' AS note
    FROM teach.order_update_events t
    UNION ALL
    SELECT 'teach.recon_orders', COUNT(*), md5(string_agg(t::text, '|' ORDER BY t::text)),
           '逐单对账的应付金额'
    FROM teach.recon_orders t
    UNION ALL
    SELECT 'teach.recon_payments', COUNT(*), md5(string_agg(t::text, '|' ORDER BY t::text)),
           '逐单对账的分次支付、未入账流水和缺失订单样本'
    FROM teach.recon_payments t
    UNION ALL
    SELECT 'teach.recon_refunds', COUNT(*), md5(string_agg(t::text, '|' ORDER BY t::text)),
           '逐单对账的分次退款、未入账流水和超额退款样本'
    FROM teach.recon_refunds t
) samples;

INSERT INTO learning.lab
    (module_code, code, title, level, difficulty, task_type, summary, scenario, objective, steps, table_refs,
     starter_sql, expected_sql, static_policy, rubric, pass_score, estimated_minutes, status, version, order_no,
     project_code, related_features, knowledge, dataset_refs)
VALUES
    ('de-m2', 'de-l2-09', '稳定去重：更新时间并列时选版本', 'L2', 'medium', 'SQL',
     '每个订单保留一条版本记录，先比较更新时间，再按来源序号解决时间并列。',
     '订单快照每天同步。相同订单的两个版本可能在同一时刻更新，此时上游确认 source_seq 越大越新。不同更新时间的 source_seq 不能直接比较。报表重跑时，同一批输入应选出同一版本。',
     '对 order_update_events 按 order_id 保留一条记录。先选 updated_at 最大的记录，并列时选 source_seq 最大的记录。依次输出 order_id、updated_at、source_seq、order_amount，按 order_id 升序。',
     $j$[
       {"title":"明确保留粒度","detail":"源表是一条同步版本一行，输出是一单一行。先找哪些订单出现多个版本。"},
       {"title":"写出完整排序规则","detail":"先按 updated_at 倒序，再按 source_seq 倒序。event_id 用于标识事件，题设用 source_seq 表示同一时刻的业务顺序。"},
       {"title":"核对边界","detail":"用更新时间并列、较旧记录来源序号反而更大、只有一条记录的订单验证结果。"}
     ]$j$,
     $j$["teach.order_update_events"]$j$,
     $q$SELECT order_id, updated_at, source_seq, order_amount
FROM order_update_events
ORDER BY order_id, updated_at, source_seq;$q$,
     $q$WITH versions AS (
    SELECT order_id, updated_at, source_seq, order_amount,
           ROW_NUMBER() OVER (PARTITION BY order_id ORDER BY updated_at DESC, source_seq DESC) AS version_rank
    FROM order_update_events
)
SELECT order_id, updated_at, source_seq, order_amount
FROM versions
WHERE version_rank = 1
ORDER BY order_id;$q$,
     $j$ {"requireSelect":true,"disallowSelectStar":true,"orderedResult":true} $j$,
     $j$[
       {"key":"safety","name":"只读查询","weight":20},
       {"key":"result","name":"每单的最新版本与输出顺序","weight":80}
     ]$j$,
     70, 25, 'published', 1, 6, NULL,
     $j$["SQL开发","物理模型"]$j$,
     $j$[
       {"title":"完整排序决定结果","detail":"在选取第一行的窗口内写全业务排序键。外层 ORDER BY 只能决定显示顺序，不能修正窗口内选择。"},
       {"title":"历史记录回放","detail":"输入行序不是业务时间。分区重跑、并行读取或数据重放时，依然使用同一版本规则。"}
     ]$j$,
     $j$["teach.order_update_events@1"]$j$),
    ('dg-m1', 'dg-l1-04', '逐单对账：定位支付与退款差异', 'L2', 'hard', 'SQL',
     '分别聚合支付和退款，再按订单识别孤儿支付、支付差额和超额退款。',
     '汇总对账发现异常，但财务人员需要定位每个异常订单。订单表一单一行，支付和退款各自可能一单多行。只有 posted 为 true 的金额参加核对。未入账或在任一侧缺失的记录需要按题目口径处理。',
     '按订单分别汇总已入账支付和退款。缺订单但有已入账支付记 ORPHAN_PAYMENT；订单存在且应付与已入账支付合计不等记 PAYMENT_MISMATCH；退款合计大于支付合计记 EXCESS_REFUND。一单命中多项就输出多行。依次输出 order_id、issue_code、order_amount（无订单为 NULL）、paid_amount、refund_amount（无对应入账流水为 0），按 order_id、issue_code 升序。',
     $j$[
       {"title":"先归一粒度","detail":"只保留 posted 为 true 的流水，分别把支付和退款聚合到一单一行。"},
       {"title":"保留缺边记录","detail":"订单号取订单、已入账支付、已入账退款三侧的并集，再关联各侧的一单一行结果。没有支付或退款的金额按 0 处理。"},
       {"title":"分别判断异常","detail":"三个规则独立检查，不用只返回第一个命中项的 CASE。正常订单无需输出。"}
     ]$j$,
     $j$["teach.recon_orders","teach.recon_payments","teach.recon_refunds"]$j$,
     $q$SELECT order_id, SUM(amount) AS paid_amount
FROM recon_payments
WHERE posted
GROUP BY order_id
ORDER BY order_id;$q$,
     $q$WITH paid AS (
    SELECT order_id, SUM(amount) AS paid_amount
    FROM recon_payments
    WHERE posted
    GROUP BY order_id
), refunded AS (
    SELECT order_id, SUM(amount) AS refund_amount
    FROM recon_refunds
    WHERE posted
    GROUP BY order_id
), order_keys AS (
    SELECT order_id FROM recon_orders
    UNION SELECT order_id FROM paid
    UNION SELECT order_id FROM refunded
), balances AS (
    SELECT k.order_id, o.order_amount,
           COALESCE(p.paid_amount, 0) AS paid_amount,
           COALESCE(r.refund_amount, 0) AS refund_amount
    FROM order_keys k
    LEFT JOIN recon_orders o ON o.order_id = k.order_id
    LEFT JOIN paid p ON p.order_id = k.order_id
    LEFT JOIN refunded r ON r.order_id = k.order_id
)
SELECT order_id, 'ORPHAN_PAYMENT' AS issue_code, order_amount, paid_amount, refund_amount
FROM balances
WHERE order_amount IS NULL AND paid_amount > 0
UNION ALL
SELECT order_id, 'PAYMENT_MISMATCH', order_amount, paid_amount, refund_amount
FROM balances
WHERE order_amount IS NOT NULL AND order_amount <> paid_amount
UNION ALL
SELECT order_id, 'EXCESS_REFUND', order_amount, paid_amount, refund_amount
FROM balances
WHERE refund_amount > paid_amount
ORDER BY order_id, issue_code;$q$,
     $j$ {"requireSelect":true,"disallowSelectStar":true,"orderedResult":true} $j$,
     $j$[
       {"key":"safety","name":"只读查询","weight":20},
       {"key":"result","name":"逐单金额、异常类型与输出顺序","weight":80}
     ]$j$,
     70, 35, 'published', 1, 4, 'proj-quality',
     $j$["数据质量","指标管理"]$j$,
     $j$[
       {"title":"先聚合再关联","detail":"同一订单有两笔支付和两笔退款时，直接关联流水会产生四行，支付和退款都被重复累计。"},
       {"title":"缺失不等于金额为零","detail":"缺订单保留 NULL 以识别孤儿支付。已入账流水缺失则以 0 表示该侧没有本次对账应计的金额。"},
       {"title":"多异常保持独立","detail":"同一订单既可能支付不足又可能退款超过支付，因此结果粒度是订单与异常类型的组合。"}
     ]$j$,
     $j$["teach.recon_orders@1","teach.recon_payments@1","teach.recon_refunds@1"]$j$);

INSERT INTO learning.lab_skill (lab_code, skill_code, weight) VALUES
    ('de-l2-09', 'de-dedup', 1.0),
    ('dg-l1-04', 'dg-reconcile', 1.0);
