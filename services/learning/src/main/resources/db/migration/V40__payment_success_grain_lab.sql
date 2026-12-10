-- 独立教学样本用于比较支付尝试与订单的粒度，保留现有支付任务的数据。
CREATE TABLE teach.payment_attempts (
    attempt_id BIGINT PRIMARY KEY,
    order_id   BIGINT,
    pay_status VARCHAR(16) NOT NULL CHECK (pay_status IN ('SUCCESS', 'FAIL')),
    dt         DATE        NOT NULL
);

INSERT INTO teach.payment_attempts (attempt_id, order_id, pay_status, dt) VALUES
    (1, 1001, 'FAIL',    DATE '2026-08-05'),
    (2, 1001, 'SUCCESS', DATE '2026-08-05'),
    (3, 1002, 'FAIL',    DATE '2026-08-05'),
    (4, 1001, 'SUCCESS', DATE '2026-08-06'),
    (5, 1001, 'SUCCESS', DATE '2026-08-06'),
    (6, 1003, 'FAIL',    DATE '2026-08-06'),
    (7, NULL, 'SUCCESS', DATE '2026-08-06'),
    (8, NULL, 'FAIL',    DATE '2026-08-06'),
    (9, NULL, 'FAIL',    DATE '2026-08-07');

INSERT INTO learning.dataset_manifest
    (code, version, table_name, row_count, checksum, license, source, pii_reviewed, note)
SELECT 'teach.payment_attempts', 1, 'teach.payment_attempts', COUNT(*),
       md5(string_agg(t::text, '|' ORDER BY t::text)),
       'internal-training', 'synthetic', true, '支付重试、重复成功、跨日记录和未知订单号样本'
FROM teach.payment_attempts t;

-- 把进阶题接在支付日报之后，既有任务的相对顺序和进度由原题号保留。
UPDATE learning.lab
SET order_no = order_no + 1
WHERE module_code = 'da-m1' AND order_no >= 2;

INSERT INTO learning.lab
    (module_code, code, title, level, difficulty, task_type, summary, scenario, objective, steps, table_refs,
     starter_sql, expected_sql, static_policy, rubric, pass_score, estimated_minutes, status, version, order_no,
     related_features, knowledge, dataset_refs)
VALUES
    ('da-m1', 'da-l1-04', '支付成功率对比：流水与订单口径', 'L1', 'medium', 'SQL',
     '比较按支付尝试和按订单统计的成功率，从结果解释重试和缺失订单号的影响。',
     '支付组完成基础日报（da-l1-01）后，发现同一个订单一天内可能重试多次。请用本题的 payment_attempts 样本为每天补充两种成功率。每行代表一次支付尝试，dt 是尝试发生日期，SUCCESS 表示成功。',
     '每个有流水的日期输出一行，依次为 dt、attempt_count（全部尝试数）、successful_attempts（成功尝试数）、attempt_success_pct（流水成功率）、order_count（有非空订单号的不同订单数）、successful_orders（当天至少有一次成功尝试的不同订单数）、order_success_pct（订单成功率）。空订单号只纳入流水口径。同一订单跨日分别计数。百分比保留两位小数，订单分母为零时返回 NULL，按 dt 升序。',
     $j$[
       {"title":"区分两种粒度","detail":"流水口径保留失败尝试和空订单号。订单口径每个 dt、order_id 最多计一次，空订单号排除。"},
       {"title":"识别成功订单","detail":"同日某订单有一次 SUCCESS 就算成功，失败后重试成功或多次成功都只计算一个成功订单。"},
       {"title":"检查边界并提交","detail":"两种分母分别使用各自的总数。只有空订单号的日期也要输出，订单数和成功订单数为 0，订单成功率为 NULL。"}
     ]$j$,
     $j$["teach.payment_attempts"]$j$,
     $q$SELECT dt, attempt_id, order_id, pay_status
FROM payment_attempts
ORDER BY dt, attempt_id;$q$,
     $q$WITH daily AS (
    SELECT dt,
           COUNT(*) AS attempt_count,
           COUNT(*) FILTER (WHERE pay_status = 'SUCCESS') AS successful_attempts,
           COUNT(DISTINCT order_id) AS order_count,
           COUNT(DISTINCT order_id) FILTER (WHERE pay_status = 'SUCCESS') AS successful_orders
    FROM payment_attempts
    GROUP BY dt
)
SELECT dt,
       attempt_count,
       successful_attempts,
       ROUND(successful_attempts * 100.0 / attempt_count, 2) AS attempt_success_pct,
       order_count,
       successful_orders,
       ROUND(successful_orders * 100.0 / NULLIF(order_count, 0), 2) AS order_success_pct
FROM daily
ORDER BY dt;$q$,
     $j$ {"requireSelect":true,"disallowSelectStar":true,"orderedResult":true} $j$,
     $j$[
       {"key":"safety","name":"只读查询","weight":20},
       {"key":"result","name":"两种口径的每日结果","weight":80}
     ]$j$,
     70, 20, 'published', 1, 2,
     $j$["数据分析","指标资产"]$j$,
     $j$[
       {"title":"先定业务口径","detail":"A 订单失败后成功，B 订单失败一笔。流水成功率是 1 ÷ 3，订单成功率是 1 ÷ 2；两个比例分别回答每次尝试和每个订单的问题。"},
       {"title":"没有可识别订单时","detail":"NULL 表示没有订单分母，0% 表示有订单但没有成功订单。两者应在日报上区分。"},
       {"title":"面试追问","detail":"某订单当天尝试三次、第二天又成功一次，它在哪几天进入各自的分母？如果业务按订单首次尝试日归属，你需要哪些额外数据和口径？"}
     ]$j$,
     $j$["teach.payment_attempts@1"]$j$);

INSERT INTO learning.lab_skill (lab_code, skill_code, weight)
VALUES ('da-l1-04', 'da-metric', 1.0);
