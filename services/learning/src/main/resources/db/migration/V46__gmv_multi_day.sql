-- 进阶选练单独存档，V45 的进度、项目推荐与求职作品仍只读取基础日报。
CREATE TABLE learning.gmv_multi_workspace (LIKE learning.gmv_workspace INCLUDING ALL);

CREATE TABLE learning.gmv_multi_source (
    dt date NOT NULL,
    order_id bigint NOT NULL,
    shop_id bigint,
    quantity integer NOT NULL,
    unit_price numeric(12,2) NOT NULL,
    is_deleted boolean NOT NULL,
    updated_at timestamp NOT NULL,
    event_id bigint PRIMARY KEY,
    late boolean NOT NULL DEFAULT false
);

-- 同一时刻以 event_id 较大者为准。跨时刻仍按更新时间，事件号不代表全局时间顺序。
INSERT INTO learning.gmv_multi_source VALUES
    ('2026-08-01', 2001, 9001,  3, 19.90, false, '2026-08-01 09:00', 101, false),
    ('2026-08-01', 2001, 9001,  2, 19.90, false, '2026-08-01 09:00', 102, false),
    ('2026-08-01', 2002, NULL,  1, 29.50, false, '2026-08-01 10:30', 103, false),
    ('2026-08-01', 2003, 9001,  1, 15.00, false, '2026-08-01 13:00', 104, false),
    ('2026-08-01', 2004, 9002,  1, 55.00, false, '2026-08-01 14:00', 109, false),
    ('2026-08-01', 2004, 9002,  1, 55.00, true,  '2026-08-01 14:10', 105, false),
    ('2026-08-02', 2005, 9001,  1, 12.40, false, '2026-08-02 08:20', 106, false),
    ('2026-08-02', 2006, 9002,  1, 80.00, false, '2026-08-02 09:10', 107, false),
    ('2026-08-02', 2006, NULL,  2, 20.00, false, '2026-08-02 09:10', 108, false),
    ('2026-08-02', 2007, NULL,  1,  8.25, false, '2026-08-02 10:15', 110, false),
    ('2026-08-02', 2008, 9002,  0, 88.00, false, '2026-08-02 11:30', 111, false),
    ('2026-08-01', 2002, 9002,  2, 29.50, false, '2026-08-03 00:15', 112, true);
