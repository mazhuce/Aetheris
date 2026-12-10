-- 两道实时链路练习共用一份合成投递日志。时钟统一，重投保持业务载荷不变。
CREATE TABLE teach.stream_payment_events (
    delivery_id BIGINT PRIMARY KEY,
    event_id    VARCHAR(32) NOT NULL,
    occurred_at TIMESTAMP NOT NULL,
    arrived_at  TIMESTAMP NOT NULL CHECK (arrived_at >= occurred_at),
    amount      NUMERIC(12, 2) NOT NULL CHECK (amount > 0)
);

INSERT INTO teach.stream_payment_events (delivery_id, event_id, occurred_at, arrived_at, amount) VALUES
    (1,  'PAY-101', TIMESTAMP '2026-08-05 10:00:15', TIMESTAMP '2026-08-05 10:00:20', 100),
    (2,  'PAY-102', TIMESTAMP '2026-08-05 10:04:30', TIMESTAMP '2026-08-05 10:05:30',  40),
    (3,  'PAY-101', TIMESTAMP '2026-08-05 10:00:15', TIMESTAMP '2026-08-05 10:05:40', 100),
    (4,  'PAY-103', TIMESTAMP '2026-08-05 10:05:00', TIMESTAMP '2026-08-05 10:05:45',  70),
    (5,  'PAY-104', TIMESTAMP '2026-08-05 10:03:10', TIMESTAMP '2026-08-05 10:07:00',  25),
    (6,  'PAY-105', TIMESTAMP '2026-08-05 10:02:00', TIMESTAMP '2026-08-05 10:07:01',  60),
    (7,  'PAY-103', TIMESTAMP '2026-08-05 10:05:00', TIMESTAMP '2026-08-05 10:08:00',  70),
    (8,  'PAY-106', TIMESTAMP '2026-08-05 10:09:59', TIMESTAMP '2026-08-05 10:11:00',  30),
    (9,  'PAY-105', TIMESTAMP '2026-08-05 10:02:00', TIMESTAMP '2026-08-05 10:11:10',  60),
    (10, 'PAY-107', TIMESTAMP '2026-08-05 10:10:00', TIMESTAMP '2026-08-05 10:18:00',  80),
    (11, 'PAY-106', TIMESTAMP '2026-08-05 10:09:59', TIMESTAMP '2026-08-05 10:18:10',  30),
    (12, 'PAY-108', TIMESTAMP '2026-08-05 10:07:00', TIMESTAMP '2026-08-05 10:19:01',  20),
    (13, 'PAY-108', TIMESTAMP '2026-08-05 10:07:00', TIMESTAMP '2026-08-05 10:19:02',  20),
    (14, 'PAY-104', TIMESTAMP '2026-08-05 10:03:10', TIMESTAMP '2026-08-05 10:19:03',  25);

INSERT INTO learning.dataset_manifest
    (code, version, table_name, row_count, checksum, license, source, pii_reviewed, note)
SELECT 'teach.stream_payment_events', 1, 'teach.stream_payment_events', COUNT(*),
       md5(string_agg(t::text, '|' ORDER BY t::text)),
       'internal-training', 'synthetic', true, '支付事件的投递、迟到、重投和检查点恢复样本'
FROM teach.stream_payment_events t;

INSERT INTO learning.lab
    (module_code, code, title, level, difficulty, task_type, summary, scenario, objective, steps, table_refs,
     starter_sql, expected_sql, static_policy, rubric, pass_score, estimated_minutes, status, version, order_no,
     related_features, knowledge, dataset_refs)
VALUES
    ('ops-m2', 'ops-l3-05', '五分钟支付窗口：在线与离线对账', 'L3', 'medium', 'SQL',
     '用同一份投递日志核对实时截止口径与去重后的离线金额。',
     '支付日报从投递日志重算。同一 event_id 的投递携带相同业务载荷，取 delivery_id 最小的一行作为业务事件的首次投递。所有事件均为成功支付，occurred_at 和 arrived_at 使用同一时钟。',
     '按 occurred_at 向下取整到五分钟，窗口左闭右开。在线汇总接纳首次到达时间不晚于窗口结束加两分钟的事件，恰好到截止时刻也算。离线汇总保留所有首次投递。输出 window_start、online_amount、offline_amount、delta_amount（离线减在线），以窗口起点升序排列。只有迟到事件的窗口也保留，在线金额为 0。',
     $j$[
       {"title":"先确定业务事件","detail":"每个 event_id 只保留 delivery_id 最小的记录。重投的 arrived_at 可能越过截止时间，不能替换首次到达时间。"},
       {"title":"按发生时间切窗口","detail":"把 occurred_at 截到分钟，再减去分钟数除以五的余数。恰落在窗口结束时归下一个窗口。"},
       {"title":"对比两种金额","detail":"根据首次 arrived_at 做条件聚合，补齐在线金额的零值，再用离线金额减在线金额。"}
     ]$j$,
     $j$["teach.stream_payment_events"]$j$,
     $q$SELECT delivery_id, event_id, occurred_at, arrived_at, amount
FROM stream_payment_events
ORDER BY delivery_id;$q$,
     $q$WITH first_deliveries AS (
    SELECT event_id, MIN(delivery_id) AS first_delivery_id
    FROM stream_payment_events
    GROUP BY event_id
), windowed AS (
    SELECT DATE_TRUNC('minute', e.occurred_at)
           - MOD(EXTRACT(MINUTE FROM e.occurred_at), 5) * INTERVAL '1 minute' AS window_start,
           e.arrived_at, e.amount
    FROM stream_payment_events e
    JOIN first_deliveries f ON e.delivery_id = f.first_delivery_id
), totals AS (
    SELECT window_start,
           COALESCE(SUM(amount) FILTER (WHERE arrived_at <= window_start + INTERVAL '7 minutes'), 0) AS online_amount,
           SUM(amount) AS offline_amount
    FROM windowed
    GROUP BY window_start
)
SELECT window_start, online_amount, offline_amount, offline_amount - online_amount AS delta_amount
FROM totals
ORDER BY window_start;$q$,
     $j$ {"requireSelect":true,"disallowSelectStar":true,"orderedResult":true} $j$,
     $j$[
       {"key":"safety","name":"只读查询","weight":20},
       {"key":"result","name":"按窗口核对在线金额、离线金额和差额","weight":80}
     ]$j$,
     70, 30, 'published', 1, 3,
     $j$["实时计算","运行验收"]$j$,
     $j$[
       {"title":"区分两种时间","detail":"发生时间决定归属窗口，到达时间决定这次在线汇总是否接纳。"},
       {"title":"先去重再对账","detail":"先按业务事件去重，再用同一窗口分组比较两边金额，才能把差额归因到迟到。"},
       {"title":"固定截止的适用范围","detail":"本题按窗口结束加两分钟推导固定时钟截止。真实系统还要验证 Watermark 如何推进和迟到事件如何补正。"}
     ]$j$,
     $j$["teach.stream_payment_events@1"]$j$),
    ('ops-m2', 'ops-l3-06', '检查点恢复：区分重放与新事件', 'L3', 'medium', 'SQL',
     '用检查点和已见业务事件状态判断恢复后哪些投递可以计入结果。',
     '消费任务完成 delivery_id 到 5（含）的处理并保存检查点。恢复后的投递按 delivery_id 递增，可能包含已处理事件，也可能把本次首次遇到的事件再投一次。event_id 是稳定业务键，delivery_id 只标识投递。',
     '输出所有 delivery_id 大于 5 的投递，列顺序为 delivery_id、event_id、processing_action。若事件在检查点以前或检查点当时已经出现，标为 SEEN_BEFORE_CHECKPOINT；若本次恢复后的更早投递已出现同一事件，标为 DUPLICATE_AFTER_RESTART；其余标为 NEW_EVENT。按 delivery_id 升序排列。',
     $j$[
       {"title":"恢复已见业务事件","detail":"用完整日志确定每个 event_id 最小 delivery_id。最小位置不大于 5 时，恢复后的所有同事件投递都属检查点前已见。"},
       {"title":"识别恢复阶段重复","detail":"若首次位置大于 5，只有首次投递计为新事件，之后是恢复后的重复投递。"},
       {"title":"用边界位置核对","detail":"先在完整日志确定首见位置，再只输出检查点以后的行。"}
     ]$j$,
     $j$["teach.stream_payment_events"]$j$,
     $q$SELECT delivery_id, event_id
FROM stream_payment_events
ORDER BY delivery_id;$q$,
     $q$WITH first_deliveries AS (
    SELECT event_id, MIN(delivery_id) AS first_delivery_id
    FROM stream_payment_events
    GROUP BY event_id
)
SELECT e.delivery_id, e.event_id,
       CASE
           WHEN f.first_delivery_id <= 5 THEN 'SEEN_BEFORE_CHECKPOINT'
           WHEN f.first_delivery_id < e.delivery_id THEN 'DUPLICATE_AFTER_RESTART'
           ELSE 'NEW_EVENT'
       END AS processing_action
FROM stream_payment_events e
JOIN first_deliveries f ON e.event_id = f.event_id
WHERE e.delivery_id > 5
ORDER BY e.delivery_id;$q$,
     $j$ {"requireSelect":true,"disallowSelectStar":true,"orderedResult":true} $j$,
     $j$[
       {"key":"safety","name":"只读查询","weight":20},
       {"key":"result","name":"恢复后的投递分类与顺序","weight":80}
     ]$j$,
     70, 25, 'published', 1, 4,
     $j$["实时计算","任务恢复"]$j$,
     $j$[
       {"title":"位置和业务键各司其职","detail":"读取位置决定从哪继续消费，业务键与已见状态决定同一业务事件是否重复生效。"},
       {"title":"检查点恢复范围","detail":"真实恢复还要核对来源位置、计算状态和目标写入是否协调提交，本题演练的是恢复后的事件分类。"}
     ]$j$,
     $j$["teach.stream_payment_events@1"]$j$);

INSERT INTO learning.lab_skill (lab_code, skill_code, weight) VALUES
    ('ops-l3-05', 'ops-acceptance', 1.0),
    ('ops-l3-06', 'ops-retry-alert', 1.0);
