-- 用学生直接能照着做的题面更新系统内置实训。管理员保存题目时会写入作者并增加版本。
WITH prompts(code, title, summary, requirements, hints) AS (
    VALUES
    -- da
    ('da-l1-01',
     $text$按天算支付成功率$text$, $text$查每天的支付笔数、成功笔数和成功率。$text$,
     $text$用 payments，按支付日期 dt 统计。pay_status 为 SUCCESS 算成功，所有流水都计入总笔数。
输出 dt、success_pays（成功笔数）、total_pays（总笔数）、success_rate（成功笔数占总笔数的百分比，保留两位小数）。按 dt 升序。$text$,
     $json$[{"title":"先数总笔数","detail":"按日期分组后，只给成功笔数加状态条件。"}]$json$),

    ('da-l1-02',
     $text$按品类排销售额$text$, $text$算每个品类的销售额和订单数。$text$,
     $text$用 orders_raw，只取 is_deleted = false 且 quantity > 0 的行。
每行金额是 quantity × unit_price。每个品类把行金额相加，订单数按 order_id 去重。
输出 category、revenue（销售额）、orders（订单数）。按 revenue 降序。$text$,
     $json$[{"title":"区分两种计数","detail":"销售额按行相加，订单数按订单号去重。"}]$json$),

    ('da-l1-03',
     $text$按城市算客单价$text$, $text$查每个城市有多少笔订单、平均每笔多少钱。$text$,
     $text$用 user_id 关联 orders_raw 和 users，只统计能匹配到用户、未删除且 quantity > 0 的订单行。
按城市把 quantity × unit_price 相加，再除以不同订单号的数量。
输出 city、orders（订单数）、avg_order_value（客单价，保留两位小数）。按 avg_order_value 降序。$text$,
     $json$[{"title":"先认城市","detail":"城市取自 users，金额取自 orders_raw。检查关联后每笔订单对应的行。"}]$json$),

    ('da-l1-04',
     $text$比较两种支付成功率$text$, $text$按天分别计算每次支付和每笔订单的成功率。$text$,
     $text$用 payment_attempts，按日期 dt 统计。每行是一次支付尝试，pay_status 为 SUCCESS 算成功。
按次数算时包含所有流水。按订单算时排除空订单号，同一天同一订单只算一次，当天至少成功一次就算成功。跨日分别算。
输出 dt、attempt_count、successful_attempts、attempt_success_pct、order_count、successful_orders、order_success_pct。
两个百分比都保留两位小数。当日订单数为 0 时，订单成功率返回 NULL。按 dt 升序。$text$,
     $json$[{"title":"先列分子和分母","detail":"按次数用行数，按订单用不同订单号的数量。"}]$json$),

    ('da-l2-01',
     $text$比较相邻有数据日期的 GMV$text$, $text$查每天的成交总额，以及比上一个有数据日期涨跌多少。$text$,
     $text$用 orders_raw，只取未删除且 quantity > 0 的行。每天的 GMV 是 quantity × unit_price 的合计。
用 LAG 取上一个有数据日期的 GMV。涨跌百分比是（本期 − 上期）÷ 上期 × 100。没有上期值或上期为 0 时，涨跌百分比返回 NULL。
输出 dt、gmv、prev_gmv、growth_pct（保留两位小数）。按 dt 升序。$text$,
     $json$[{"title":"先生成日报","detail":"先让每天只有一行，再按日期用窗口函数取上一行。"}]$json$),

    ('da-l2-02',
     $text$算注册用户的下单率$text$, $text$查有多少注册用户、其中多少人下过单。$text$,
     $text$用 users 作为注册用户清单，通过 user_id 左连接 orders_raw。符合 is_deleted = false 和 quantity > 0 的订单行才算下过单。
人数都按 user_id 去重。下单率是下过单的注册用户数 ÷ 注册用户总数 × 100。
返回一行 registered_users、buyers、conversion_rate（保留两位小数）。$text$,
     $json$[{"title":"保留没下单的用户","detail":"把右表的订单条件放进 LEFT JOIN 的 ON 中。"}]$json$),

    ('da-l2-03',
     $text$按下单日算退款率$text$, $text$查每天的订单中，有多少笔发生过退款。$text$,
     $text$以 orders_raw.dt 为下单日期，只统计未删除的订单。按 order_id 查 refunds，有一条或多条退款记录都算发生过退款。
每个日期用不同的退款订单数 ÷ 不同的订单数 × 100。
输出 dt、orders、refunded_orders、refund_rate（保留两位小数）。按 dt 升序。$text$,
     $json$[{"title":"注意一单多次退款","detail":"用订单号数退款订单，保留没有退款记录的订单。"}]$json$),

    ('da-l2-04',
     $text$算品类排名和销售额占比$text$, $text$按销售额给品类排名，再算每个品类占总额的百分比。$text$,
     $text$用 orders_raw，只取未删除且 quantity > 0 的行。每行金额为 quantity × unit_price。
按品类合计金额。用 RANK 按金额从高到低排名，金额相同的品类并列。占比是品类金额 ÷ 所有品类金额 × 100。
输出 category、revenue、rnk、share_pct（保留两位小数）。按 rnk 升序。$text$,
     $json$[{"title":"先按品类汇总","detail":"每个品类只留一行后，再用窗口函数排名和计算总额。"}]$json$),

    ('da-l2-05',
     $text$比较不同访客的转化率$text$, $text$按访客类型统计有多少次访问带来了购买。$text$,
     $text$用公开购物会话样本 online_shoppers。每行是一段会话，revenue 为 true 算购买，按 visitor_type 分组。
输出 visitor_type、sessions（总会话数）、conversions（购买会话数）、conversion_rate（购买会话数占总会话数的百分比，保留两位小数）。
先按 conversion_rate 降序，再按 visitor_type 升序。$text$,
     $json$[{"title":"别漏掉没买的会话","detail":"总会话数包括购买和未购买，用 COUNT 分别计数。"}]$json$),

    ('da-l3-01',
     $text$算单次和复购买家的消费$text$, $text$把买家按订单数分成两组，查每组人数和人均消费。$text$,
     $text$用 orders_raw。每个 order_id 保留 updated_at 最新的一行，再取未删除、quantity > 0 且 user_id 有值的订单。
同一用户有 2 笔及以上订单归为「复购」，只有 1 笔归为「单次」。先算每个用户的消费总额，再求各组的人均消费。
输出 segment、users、avg_spend（保留两位小数）。按 segment 升序，只输出有买家的分组。$text$,
     $json$[{"title":"先整理订单","detail":"重复的订单快照只保留最新的一条，游客也要排除。"},
       {"title":"先算每人消费","detail":"每人一行后，再按订单数分组计算人数和平均值。"}]$json$),

    -- de
    ('de-l1-01',
     $text$查一天的订单金额$text$, $text$查 2026-08-01 的订单记录和每行金额。$text$,
     $text$用 orders_raw，筛选 dt = 2026-08-01。每行金额等于 quantity × unit_price。
只输出 order_id、user_id、amount，保留当天的所有记录。$text$,
     $json$[{"title":"检查输出列","detail":"原表没有要求的 amount 列，计算后给它起这个列名。"}]$json$),

    ('de-l1-02',
     $text$查金额超过 500 的已支付记录$text$, $text$按金额从高到低取最多 100 条已支付记录。$text$,
     $text$用 orders_raw，只取 order_status 为 paid、quantity > 0 且 quantity × unit_price > 500 的行。
输出 order_id、user_id、amount（quantity × unit_price）。按 amount 降序，最多返回 100 行。$text$,
     $json$[{"title":"先筛选，再限制行数","detail":"把状态、数量和金额条件写好，最后排序取前 100 行。"}]$json$),

    ('de-l1-03',
     $text$数注册用户和游客的订单行$text$, $text$查订单表里有多少条注册用户记录、多少条游客记录。$text$,
     $text$用 orders_raw 全表。user_id 有值算注册用户，user_id 为 NULL 算游客。按原表行数计，不按用户或订单号去重。
返回一行 member_orders（注册用户订单行数）、guest_orders（游客订单行数）、total_orders（总行数）。$text$,
     $json$[{"title":"判断空值","detail":"用 IS NULL 和 IS NOT NULL 把订单行分成两组。"}]$json$),

    ('de-l1-04',
     $text$查订单状态的中文名称$text$, $text$给 2026-08-03 的订单补上状态名称。$text$,
     $text$用 orders_raw 和 order_status_dict，按 order_status 对应 status_code。仅使用 is_valid 为 true 的字典记录。
保留当天的所有订单。找不到有效状态名称时填「未知」。
输出 order_id、order_status、status_name。按 order_id 升序。$text$,
     $json$[{"title":"保留找不到名称的订单","detail":"用 LEFT JOIN 关联字典，并在关联条件中判断字典是否有效。"}]$json$),

    ('de-l1-05',
     $text$按订单状态统计笔数和金额$text$, $text$查 2026-08-01 各种状态分别有多少行、多少金额。$text$,
     $text$用 orders_raw，只取 dt = 2026-08-01 且 quantity > 0 的行。按 order_status 分组，金额为 quantity × unit_price 的合计。
输出 order_status、order_cnt（行数）、total_amount。按 order_status 升序。$text$,
     $json$[{"title":"一组一个状态","detail":"每组用 COUNT 计行数，用 SUM 加总各行金额。"}]$json$),

    ('de-l1-06',
     $text$数订单行、订单号和买家$text$, $text$对比订单表的总行数、不同订单号数量和不同用户数。$text$,
     $text$用 orders_raw 全表。不同用户数忽略空的 user_id。
返回一行 order_rows、distinct_orders、distinct_users。$text$,
     $json$[{"title":"分别看行和键","detail":"总行数与去重后的订单号、用户 ID 是三个不同的计数。"}]$json$),

    ('de-l1-07',
     $text$查订单记录超过一行的店铺$text$, $text$找出 2026-08-01 有至少两条订单记录的店铺。$text$,
     $text$用 orders_raw 和 shop_dim，按 shop_id 关联。只取 dt = 2026-08-01 且 quantity > 0 的行。
按 shop_name 统计行数，保留行数 > 1 的组。输出 shop_name、order_cnt，按 order_cnt 降序。$text$,
     $json$[{"title":"分组后再筛","detail":"日期和数量条件先筛原表，店铺的行数条件等分组后再检查。"}]$json$),

    ('de-l2-01',
     $text$每个订单只保留最新记录$text$, $text$清理 2026-08-01 的重复订单记录。$text$,
     $text$用 orders_raw，只取 dt = 2026-08-01。每个 order_id 选 updated_at 最新的一行。
输出 order_id、user_id、quantity、unit_price、order_status。按 order_id 升序。$text$,
     $json$[{"title":"每单单独排名","detail":"可以按订单号分组，用 ROW_NUMBER 把更新时间最新的一行排第一。"}]$json$),

    ('de-l2-02',
     $text$查订单状态并标出异常$text$, $text$给 2026-08-03 的订单查出状态名称，再标记无法使用的状态。$text$,
     $text$用 orders_raw 和 order_status_dict，按 order_status 对应 status_code。字典里找不到名称时，status_name 填「未登记」。
字典未登记或 is_valid 为 false 时，is_abnormal_status 为 true，其余为 false。保留当天所有订单。
输出 order_id、order_status、status_name、is_abnormal_status。按 order_id 升序。$text$,
     $json$[{"title":"保留字典里的停用状态","detail":"先关联所有字典记录，再根据是否有名称和 is_valid 标记异常。"}]$json$),

    ('de-l2-03',
     $text$清洗指定日期的订单$text$, $text$清洗 2026-08-01 的订单，并补上状态名称。$text$,
     $text$用 orders_raw，只取 dt = 2026-08-01 且 is_deleted = false 的记录。每单选 updated_at 最新的一行，再筛 quantity > 0。
用 order_status_dict 查名称，查不到就填「未登记」。
输出 order_id、user_id、quantity、unit_price、status_name。按 order_id 升序。$text$,
     $json$[{"title":"按顺序筛数据","detail":"先按指定日期和删除标记筛选，再选最新版本。最后检查选中版本的数量。"}]$json$),

    ('de-l2-04',
     $text$数一天里重复了多少订单行$text$, $text$对比去重前后的行数。$text$,
     $text$用 orders_raw，只看 dt = 2026-08-01。数原表行数和不同 order_id 的数量，去掉的行数等于两者的差。
返回一行 input_rows、dedup_rows、dup_dropped。$text$,
     $json$[{"title":"找重复用订单号","detail":"同一个 order_id 即使更新了其他字段，仍算同一订单。"}]$json$),

    ('de-l2-05',
     $text$按店铺算一天的销售$text$, $text$查 2026-08-01 各店铺的订单行数、成交额和买家数。$text$,
     $text$用 orders_raw 和 shop_dim，按 shop_id 关联。只取当天未删除且 quantity > 0 的订单行。
每个店铺每天一行。成交额是 quantity × unit_price 的合计，买家数按 user_id 去重，空用户不计入。
输出 shop_id、shop_name、dt、order_cnt（订单行数）、gmv、buyer_cnt。按 shop_id 升序。$text$,
     $json$[{"title":"明确一行代表什么","detail":"按店铺和日期分组，分别对行数、金额和用户 ID 使用合适的聚合。"}]$json$),

    ('de-l2-06',
     $text$算每日 GMV 的变动比例$text$, $text$查每天的成交总额，以及比上一个有数据日期变动多少。$text$,
     $text$用 orders_raw，只取未删除且 quantity > 0 的记录。按 dt 合计 quantity × unit_price 得到 GMV。
dod =（本期 GMV − 上一个有数据日期的 GMV）÷ 上期 GMV，保留四位小数。没有上期值或上期为 0 时返回 NULL。
输出 dt、gmv、dod。按 dt 升序。$text$,
     $json$[{"title":"先按日期汇总","detail":"在每个日期一行的结果上取上一个有数据日期。dod 输出小数比例。"}]$json$),

    ('de-l2-07',
     $text$分别算支付和履约 GMV$text$, $text$用支付流水和订单明细分别计算一遍总金额。$text$,
     $text$支付用 payments，只加 pay_status 为 SUCCESS 的 amount。履约用 orders_raw，累加未删除、quantity > 0 且状态为 paid、shipped、completed 的 quantity × unit_price。
任一口径没有匹配记录时，该金额为 0。返回一行 payment_gmv、fulfillment_gmv。$text$,
     $json$[{"title":"分开加总","detail":"先在两张表各算一次总额，再把这两个结果放到同一行。"}]$json$),

    ('de-l2-08',
     $text$把未删除订单的负数量改成 0$text$, $text$练习用一条 UPDATE 只修改符合条件的行。$text$,
     $text$更新 orders_raw 中 quantity < 0 且 is_deleted = false 的记录，把 quantity 改为 0。提交一条 UPDATE，只改符合这两个条件的行。$text$,
     $json$[{"title":"先确认会改哪些行","detail":"WHERE 同时检查数量和删除标记。"}]$json$),

    ('de-l2-09',
     $text$更新时间相同时选最新版本$text$, $text$每个订单保留一条记录。更新时间相同就用来源序号决定。$text$,
     $text$用 order_update_events。相同 order_id 先选 updated_at 最大的记录。时间相同，再选 source_seq 最大的记录。
输出 order_id、updated_at、source_seq、order_amount。按 order_id 升序。$text$,
     $json$[{"title":"依次比较两个字段","detail":"同一个订单先比时间，再比序号，每单取排序后的第一行。"}]$json$),

    -- dg
    ('dg-l1-01',
     $text$查支付行数是否异常$text$, $text$比较 2026-08-08 的支付行数和此前的日均行数。$text$,
     $text$用 payments 先按 dt 统计每天的行数。用早于 2026-08-08 的各天行数算历史平均。
波动比例 = |当天行数 − 历史平均| ÷ 历史平均。用未四舍五入的比例判断，超过 0.3 标记为异常。
输出当天的 dt、row_cnt、baseline（历史平均，保留一位小数）、fluctuation（波动比例，保留四位小数）、is_abnormal。$text$,
     $json$[{"title":"先得到每天的行数","detail":"历史基准是这些日行数的平均。当日行数不参加历史平均。"}]$json$),

    ('dg-l1-02',
     $text$查手机号缺失比例和城市合规比例$text$, $text$检查 users 里的手机号和城市字段。$text$,
     $text$手机号为 NULL 算缺失。城市属于杭州、上海、北京、深圳才算合规。两项比例的分母都用用户表总行数。
返回一行 mobile_null_rate、city_valid_rate，均输出小数比例并保留四位小数。$text$,
     $json$[{"title":"每行单独判断","detail":"把满足条件记为 1，其余记为 0，分别取平均。"}]$json$),

    ('dg-l1-03',
     $text$核对订单、支付和退款总金额$text$, $text$把三张表的金额算成一行，方便对照。$text$,
     $text$订单用 orders_raw，只算状态为 paid、未删除且 quantity > 0 的行，金额是 quantity × unit_price。
支付用 payments，只加成功流水的 amount。退款用 refunds，把所有 refund_amount 加起来。没有记录的金额按 0 算。
返回一行 order_paid_amount、paid_amount、refund_amount、net_after_refund（成功支付总额减退款总额）。$text$,
     $json$[{"title":"分三张表汇总","detail":"先单独加总每张表，再算支付扣退款后的金额。"}]$json$),

    ('dg-l1-04',
     $text$逐单查支付和退款差异$text$, $text$按订单核对应该收多少、实际收了多少以及退了多少。$text$,
     $text$用 recon_orders、recon_payments 和 recon_refunds。支付和退款只算 posted 为 true 的记录，分别按订单汇总。没有入账记录时金额算 0。
入账支付合计大于 0，但查不到订单，记 ORPHAN_PAYMENT。
有订单且应付金额与已付金额不同，记 PAYMENT_MISMATCH。
退款合计超过已付金额，记 EXCESS_REFUND。
每个异常一行，同一订单可有多行。输出 order_id、issue_code、order_amount（查不到订单填 NULL）、paid_amount、refund_amount。按 order_id、issue_code 升序。$text$,
     $json$[{"title":"保留三张表里的订单号","detail":"先从订单和两个金额汇总结果收集所有订单号，再按订单号关联。"},
       {"title":"每种异常分别判断","detail":"一笔订单可以同时命中两种条件。"}]$json$),

    ('dg-l2-01',
     $text$查订单原始表的负责人和刷新日期$text$, $text$从资产目录查一张表的基本信息。$text$,
     $text$用 table_asset，查 table_name 为 ods_orders_raw 的记录。
返回一行 table_name、layer、owner、row_count、last_refresh。$text$,
     $json$[{"title":"用表名查目录","detail":"这里查的是 table_asset 里的记录。"}]$json$),

    ('dg-l2-02',
     $text$查直接使用订单原始表的下游表$text$, $text$查哪些表直接读取 ods_orders_raw，以及各自怎样读取。$text$,
     $text$用 lineage_edge，筛选 upstream_table 为 ods_orders_raw 的记录。
输出 downstream_table、read_mode。按 downstream_table 升序。$text$,
     $json$[{"title":"先看依赖方向","detail":"把源表放在 upstream_table 的过滤条件里。"}]$json$),

    ('dg-l2-03',
     $text$比较两种买家计数$text$, $text$比较全部订单记录和有效下单记录里各有多少不同买家。$text$,
     $text$用 orders_raw，人数都按有值的 user_id 去重。
metric_code 为 browse 的行使用全表。metric_code 为 order 的行只统计未删除、quantity > 0 且状态为 paid、shipped 或 completed 的记录。browse 是本题约定的结果标签。
输出两行，每行 metric_code、metric_value。$text$,
     $json$[{"title":"分别数两次","detail":"两行用同一种去重计数，只改变筛选范围。"}]$json$),

    ('dg-l3-01',
     $text$查非在线或质量分低的表$text$, $text$列出需要检查的数据表。$text$,
     $text$用 table_asset。只要 status 不为 online，或 quality_score 小于 90，就列出来。
输出 table_name、layer、owner、status、quality_score。先按 quality_score 升序，再按 table_name 升序。$text$,
     $json$[{"title":"满足任一条件就列出","detail":"状态和质量分是两个独立的筛选条件。"}]$json$),

    ('dg-l3-02',
     $text$隐藏杭州样本用户的手机号中间四位$text$, $text$输出杭州样本用户及打码后的手机号。$text$,
     $text$用 users，筛选 city = 杭州。手机号保留前 3 位和后 4 位，中间用 ****。原值为 NULL 的保持 NULL。
输出 user_id、user_name、mobile_masked、city。按 user_id 升序。$text$,
     $json$[{"title":"单独处理空值","detail":"有手机号时再拼接前三位、星号和后四位。"}]$json$),

    -- metrics
    ('metrics-l1-01',
     $text$查停用或需要复核的指标$text$, $text$从指标字典找出状态或复核日期有问题的记录。$text$,
     $text$用 metric_dict。status 不为 active，或 last_reviewed 早于 2026-06-01，满足其中一个条件就列出。
输出 metric_code、metric_name、owner、status、last_reviewed。按 status、last_reviewed 升序。$text$,
     $json$[{"title":"用两个筛选条件","detail":"在 WHERE 中用 OR 连接状态和日期条件。"}]$json$),

    ('metrics-l1-02',
     $text$按负责人统计指标状态$text$, $text$查每个负责人有多少个启用、弃用和草稿指标。$text$,
     $text$用 metric_dict，按 owner 分组，分别数 status 为 active、deprecated 和 draft 的记录，用 FILTER 写条件计数。
输出 owner、active_cnt、deprecated_cnt、draft_cnt。先按 deprecated_cnt 降序，再按 owner 升序。$text$,
     $json$[{"title":"每组数三次","detail":"负责人只分一次组，每个计数各用自己的 status 条件。"}]$json$),

    ('metrics-l2-01',
     $text$按数据层统计在线表$text$, $text$查每层在线表的数量、平均质量分和数据总行数。$text$,
     $text$用 table_asset，按 layer 分组。三项统计都只算 status = online 的表，并用 FILTER 写条件。
用 HAVING 只保留至少有 2 张在线表的层。输出 layer、online_cnt、avg_quality（保留两位小数）、online_rows。
先按 avg_quality 降序，再按 layer 升序。$text$,
     $json$[{"title":"分别算三项","detail":"每张在线表只贡献一个质量分，行数则把这些表的 row_count 加起来。"}]$json$),

    ('metrics-l2-02',
     $text$沿血缘查出所有下游表$text$, $text$从订单原始表出发，一层一层找出后续用到它的表。$text$,
     $text$用 lineage_edge，从 ods_orders_raw 出发。直接下游为第 1 层，每多走一条依赖，层级加 1。
用 WITH RECURSIVE 和 UNION ALL 继续找下游。每条路径查到的表和层级各记一行。
输出 table_name、level。按 level、table_name 升序。$text$,
     $json$[{"title":"先走一步","detail":"先查直接下游，再把已找到的表当成下一轮的 upstream_table。"}]$json$),

    ('metrics-l2-03',
     $text$列出非在线或质量分不到 95 的表$text$, $text$从资产目录找出需要跟进的数据表。$text$,
     $text$用 table_asset。status 不为 online 或 quality_score < 95，满足其中一个条件就列出。
输出 table_name、layer、status、quality_score。按 quality_score、table_name 升序。$text$,
     $json$[{"title":"检查临界值","detail":"质量分正好是 95 的表，只有状态不在线时才会列出。"}]$json$),

    ('metrics-l2-04',
     $text$算周报的成交额、支付订单和退款比例$text$, $text$给 2026-08-01 至 2026-08-09 做一行经营汇总。$text$,
     $text$用 orders_raw，按 dt 取这 9 天，包含首尾。用 FILTER 分别计算三列。
gmv 只加未删除且 quantity > 0 的行金额（quantity × unit_price）。paid_orders 只对状态为 paid 的订单号去重计数。
refund_rate = 状态为 refunded 的行数 ÷ 这段日期的总行数 × 100。没有行时比例返回 NULL。
返回一行 gmv、paid_orders、refund_rate。gmv 和 refund_rate 保留两位小数。$text$,
     $json$[{"title":"三个指标分别筛","detail":"日期对所有列生效。有效行条件只用于 GMV，退款百分比的分母用全部日期范围内的行。"}]$json$),

    ('metrics-l2-05',
     $text$按品类算成交额和退款比例$text$, $text$查各品类的成交额和退款行占比。$text$,
     $text$用 orders_raw，按 category 分组。gmv 只加未删除且 quantity > 0 的行金额（quantity × unit_price）。
refund_rate = 本品类状态为 refunded 的行数 ÷ 本品类总行数 × 100。用 FILTER 做条件聚合。
输出 category、gmv、refund_rate。金额和百分比都保留两位小数。先按 gmv 降序，再按 category 升序。$text$,
     $json$[{"title":"退款分母用全组","detail":"每个品类按全部订单行数作为分母。"}]$json$),

    -- ops
    ('ops-l2-01',
     $text$查没设超时或超时太长的任务$text$, $text$找出已启用但需要检查超时设置的任务。$text$,
     $text$用 job_definition。只看 enabled 为 true 的任务。如果 timeout_minutes 为空或大于 60，列出该任务。
输出 job_code、job_name、schedule_cron、timeout_minutes。按 job_code 升序。$text$,
     $json$[{"title":"先筛启用状态","detail":"两种超时问题只要满足一个即可。"}]$json$),

    ('ops-l2-02',
     $text$查汇总表的直接上游$text$, $text$查 dws_metric_snapshot 从哪些表直接读取数据。$text$,
     $text$用 lineage_edge，筛选 downstream_table 为 dws_metric_snapshot。
输出 upstream_table、read_mode。按 upstream_table 升序。$text$,
     $json$[{"title":"先看依赖方向","detail":"把目标汇总表放在 downstream_table 的过滤条件里。"}]$json$),

    ('ops-l2-03',
     $text$查迟到和缺行的日期$text$, $text$列出数据到晚了或比预期少的日期。$text$,
     $text$用 daily_arrival。实际到达晚于 expected_at，或 rows_arrived 少于 expected_rows，满足任一条件就列出。
row_diff = 实际行数 − 预计行数。late_minutes = 实际到达时间 − 预计到达时间，换算为分钟并四舍五入到整数。
输出 dt、rows_arrived、expected_rows、row_diff、late_minutes。按 dt 升序。$text$,
     $json$[{"title":"先算差值","detail":"提前到达的分钟差可以为负，行数少的时候行数差也为负。"}]$json$),

    ('ops-l2-04',
     $text$补写一天的门店成交额$text$, $text$把 2026-08-05 的门店销售汇总写进 daily_shop_gmv。$text$,
     $text$从 orders_raw 读取 dt = 2026-08-05 且 is_deleted = false 的记录。按 dt 和 shop_id 分组。
gmv 为 quantity × unit_price 的行金额合计，order_cnt 为行数。
提交一条 INSERT INTO daily_shop_gmv ... SELECT，写入 dt、shop_id、gmv、order_cnt。只写这一天。$text$,
     $json$[{"title":"先看汇总结果","detail":"先核对 SELECT 的日期和店铺，再确认四列顺序与目标表一致。"}]$json$),

    ('ops-l2-05',
     $text$把 GMV 日报超时设为 60 分钟$text$, $text$修改一条任务配置。$text$,
     $text$用一条 UPDATE 修改 job_definition。只更新 job_code 为 ads_gmv_daily 的任务，将 timeout_minutes 设为 60。$text$,
     $json$[{"title":"按任务编码筛选","detail":"用 WHERE 指定要修改的那一个任务。"}]$json$),

    ('ops-l3-01',
     $text$找出发布前要复核的指标$text$, $text$从指标字典列出本次发布需要复查的记录。$text$,
     $text$用 metric_dict。status 不为 active，或 last_reviewed 早于 2026-08-01，满足一个条件就列出。
输出 metric_code、metric_name、owner、status、last_reviewed。按 last_reviewed、metric_code 升序。$text$,
     $json$[{"title":"看清日期边界","detail":"这里查早于 8 月 1 日的复核日期。"}]$json$),

    ('ops-l3-02',
     $text$查哪些上线检查没通过$text$, $text$列出当前还要处理的上线检查和对应负责人。$text$,
     $text$用 acceptance_gate，查 status 不为 passed 的记录。
输出 gate_code、gate_name、status、owner。按 gate_code 升序。$text$,
     $json$[{"title":"直接按状态筛","detail":"结果保留检查项名称和负责人，方便逐项跟进。"}]$json$),

    ('ops-l3-03',
     $text$查任务耗时和扫描比例$text$, $text$用 2026-11-16 的运行记录判断哪些任务超时。$text$,
     $text$用 task_run_log，按 run_date 取这一天。scan_pct 用整数百分比，取扫描分区数 × 100 ÷ 总分区数的整数部分。
duration_minutes 大于 60 时，verdict 填 timeout，否则填 ok。
输出 job_code、duration_minutes、scan_pct、verdict。按 job_code 升序。$text$,
     $json$[{"title":"检查 60 分钟这条边界","detail":"正好 60 分钟仍填 ok。扫描比例和超时判断分别计算。"}]$json$),

    ('ops-l3-04',
     $text$查谁访问了用户表$text$, $text$按用户汇总 2026-11-16 对 users 的查询。$text$,
     $text$从 audit_log 取 table_name 为 users 的记录。query_time 从 11 月 16 日零点起，到 11 月 17 日零点前。
按 user_name 统计查询次数和扫描行数之和。扫描合计达到 30000 行时，verdict 填 review，其余填 ok。
输出 user_name、queries、total_scan_rows、verdict。按 total_scan_rows 降序。$text$,
     $json$[{"title":"先筛一天，再按人汇总","detail":"审核条件看同一个用户当天的扫描总行数。"}]$json$),

    ('ops-l3-05',
     $text$按五分钟核对实时和离线支付$text$, $text$计算每个五分钟窗口的实时金额、离线金额和差额。$text$,
     $text$用 stream_payment_events。每个 event_id 只保留 delivery_id 最小的一条投递。
按 occurred_at 划五分钟窗口，比如 10:00:00 起到 10:05:00 前。恰好在 10:05:00 发生的事件归下一个窗口。
在线只算 arrived_at 不晚于「窗口结束时间 + 2 分钟」的记录，恰好到截止时刻也算。离线算所有去重后的记录。窗口只有迟到数据时，在线金额为 0。
输出 window_start、online_amount、offline_amount、delta_amount（离线减在线）。按 window_start 升序。$text$,
     $json$[{"title":"先去掉重复投递","detail":"一个事件只用第一次投递的到达时间。"},
       {"title":"用同一个窗口分组","detail":"比较两份金额时，只有在线汇总加上到达时间条件。"}]$json$),

    ('ops-l3-06',
     $text$判断从检查点恢复后的投递$text$, $text$逐条判断恢复后收到的是旧事件、重复投递还是新事件。$text$,
     $text$用 stream_payment_events。检查点已处理 delivery_id ≤ 5 的记录。只输出 delivery_id > 5 的记录，但判断时要看完整日志。
同一个 event_id 在检查点时或之前已经出现，填 SEEN_BEFORE_CHECKPOINT。
同一个 event_id 在恢复后更早的一条投递中已经出现，填 DUPLICATE_AFTER_RESTART。其余填 NEW_EVENT。
输出 delivery_id、event_id、processing_action。按 delivery_id 升序。$text$,
     $json$[{"title":"先确定事件第一次出现的位置","detail":"从完整日志找每个 event_id 最小的 delivery_id，再对恢复后的各行分类。"}]$json$)
)
UPDATE learning.lab AS lab
SET title = prompts.title,
    summary = prompts.summary,
    scenario = NULL,
    objective = prompts.requirements,
    steps = prompts.hints::jsonb,
    updated_at = now()
FROM prompts
WHERE lab.code = prompts.code
  AND lab.status = 'published'
  AND lab.author IS NULL
  AND lab.version = 1;

-- 复购以不同订单为准。去掉游客和重复快照，避免把同一笔订单算成复购。
UPDATE learning.lab
SET starter_sql = $sql$SELECT order_id, user_id, updated_at, is_deleted, quantity, unit_price
FROM orders_raw
ORDER BY order_id, updated_at DESC;$sql$,
    expected_sql = $sql$WITH latest_orders AS (
    SELECT DISTINCT ON (order_id) order_id, user_id, is_deleted, quantity, unit_price
    FROM orders_raw
    ORDER BY order_id, updated_at DESC
), user_totals AS (
    SELECT user_id, COUNT(*) AS orders, SUM(quantity * unit_price) AS spend
    FROM latest_orders
    WHERE is_deleted = false AND quantity > 0 AND user_id IS NOT NULL
    GROUP BY user_id
)
SELECT CASE WHEN orders >= 2 THEN '复购' ELSE '单次' END AS segment,
       COUNT(*) AS users,
       ROUND(AVG(spend), 2) AS avg_spend
FROM user_totals
GROUP BY 1
ORDER BY segment;$sql$,
    rubric = jsonb_set(rubric, '{1,detail}', to_jsonb('每单取最新记录，筛选有效的注册用户订单'::text)),
    version = version + 1
WHERE code = 'da-l3-01'
  AND status = 'published'
  AND author IS NULL
  AND version = 1;

WITH project_copy(code, old_title, title, summary, task, deliverables) AS (
    VALUES
    ('proj-gmv', $text$交易域 GMV 链路$text$, $text$从原始订单做到成交日报$text$,
     $text$用练习数据清洗订单，按店铺汇总，再计算每日成交额。$text$,
     $text$先清洗指定日期的订单，再算门店当天的成交额。最后用多天数据做日报，说明日期和金额是怎么算的。$text$,
     $json$["指定日期的订单清洗结果","门店日销售汇总","每日 GMV 和变动比例"]$json$),
    ('proj-quality', $text$交易域质量防线$text$, $text$检查交易数据质量并对账$text$,
     $text$用订单、支付和退款记录检查数据质量。$text$,
     $text$先查支付行数和用户字段有没有异常，再核对订单、支付和退款金额，列出哪几笔订单需要处理。$text$,
     $json$["支付行数波动与用户字段检查结果","订单、支付和退款总金额核对","逐单差异清单和排查说明"]$json$),
    ('proj-lineage', $text$字段变更影响面评估$text$, $text$查订单原始表的下游影响$text$,
     $text$查看订单原始表的负责人、直接下游以及统计规则。$text$,
     $text$假设订单原始表要改一个字段。先查谁负责、哪些表直接使用它，再比较两种买家计数。用结果写一份改动后要复查的清单。$text$,
     $json$["表的负责人和刷新日期","直接下游与读取方式清单","两种买家计数及复查顺序"]$json$),
    ('proj-analysis-report', $text$电商经营分析周报$text$, $text$电商经营分析报告$text$,
     $text$把每日成交额、注册下单率和退款率整理成一份报告。$text$,
     $text$完成右侧三道查询后，把结果和计算规则记下来。选一天，说清成交额变了多少、退款率怎么看，以及还需要核对什么。$text$,
     $json$["每日成交额与变动百分比","注册用户下单率","按下单日期统计的退款率和一段小结"]$json$),
    ('proj-metric-report', $text$指标运营端到端项目$text$, $text$查指标并做经营汇总$text$,
     $text$检查指标定义，查下游依赖，再做一行经营汇总。$text$,
     $text$先找出需要复核的指标，沿依赖查哪些表会受影响。最后汇总 8 月 1 日至 9 日的成交额、支付订单数和退款比例。$text$,
     $json$["待复核指标和负责人清单","下游依赖清单","经营汇总结果及三个指标的计算规则"]$json$)
)
UPDATE learning.project AS project
SET title = project_copy.title,
    summary = project_copy.summary,
    scenario = project_copy.task,
    deliverables = project_copy.deliverables::jsonb
FROM project_copy
WHERE project.code = project_copy.code
  AND project.title = project_copy.old_title
  AND project.status = 'published';
