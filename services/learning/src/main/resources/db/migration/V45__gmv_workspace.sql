-- 固定教学快照。后续教材调整或个人沙箱回收均不改变已发布的作业输入。
CREATE TABLE learning.gmv_source (
    dt date NOT NULL,
    order_id bigint NOT NULL,
    shop_id bigint NOT NULL,
    quantity integer NOT NULL,
    unit_price numeric(12,2) NOT NULL,
    is_deleted boolean NOT NULL,
    updated_at timestamp NOT NULL,
    late boolean NOT NULL DEFAULT false,
    PRIMARY KEY (order_id, updated_at)
);

-- 固定使用 V2 / V9 的示例金额与门店，不从用户可能改过的练习库取数。
INSERT INTO learning.gmv_source VALUES
    ('2026-08-01', 1001, 9001,  2, 199.00, false, '2026-08-01 10:05:00', false),
    ('2026-08-01', 1001, 9001,  2, 199.00, false, '2026-08-01 10:09:00', false),
    ('2026-08-01', 1002, 9002,  1,  59.90, false, '2026-08-01 11:10:00', false),
    ('2026-08-01', 1003, 9003,  3,  25.50, false, '2026-08-01 12:30:00', false),
    ('2026-08-01', 1101, 9001,  1, 199.00, true,  '2026-08-01 13:10:00', false),
    ('2026-08-01', 1102, 9002, -1,  59.90, false, '2026-08-01 14:10:00', false),
    ('2026-08-01', 1001, 9001,  1, 199.00, false, '2026-08-02 00:15:00', true);

-- 每人仅保留三份最近通过的作业及上次模拟发布，按 revision 比较并交换。
CREATE TABLE learning.gmv_workspace (
    learner_uid bigint PRIMARY KEY CHECK (learner_uid > 0),
    revision bigint NOT NULL CHECK (revision > 0),
    state jsonb NOT NULL CHECK (jsonb_typeof(state) = 'object' AND octet_length(state::text) <= 524288)
);
