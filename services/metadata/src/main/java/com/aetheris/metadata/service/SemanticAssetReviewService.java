package com.aetheris.metadata.service;

import com.aetheris.metadata.entity.SemanticAssetReview;
import com.aetheris.metadata.mapper.SemanticAssetReviewMapper;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.HashMap;
import java.util.Set;

@Service
public class SemanticAssetReviewService {
    private static final List<String> TYPES = List.of("logical_model", "semantic_dimension", "metric_definition");
    private final SemanticAssetReviewMapper mapper;
    private final JdbcTemplate jdbc;
    public SemanticAssetReviewService(SemanticAssetReviewMapper mapper, JdbcTemplate jdbc) { this.mapper = mapper; this.jdbc = jdbc; }

    public List<SemanticAssetReview> list(Set<String> types, String status) {
        if (types.isEmpty()) return List.of();
        String normalized = StringUtils.hasText(status) ? status.trim().toLowerCase(Locale.ROOT) : null;
        return mapper.selectList(new LambdaQueryWrapper<SemanticAssetReview>()
                .in(SemanticAssetReview::getAssetType, types)
                .eq(normalized != null, SemanticAssetReview::getStatus, normalized)
                .orderByDesc(SemanticAssetReview::getRequestedAt));
    }

    /** Resolve review visibility from the current persisted asset, never review/request fields. */
    public Map<Long, AssetState> reviewAssets(String type, List<Long> ids) {
        String table = normalizeType(type);
        if (ids.isEmpty()) return Map.of();
        if (ids.size() > 500) throw new IllegalArgumentException("资产批次过大");
        Map<Long, AssetState> result = new HashMap<>();
        jdbc.query("SELECT id, business_domain_id, status, version, updated_at FROM metadata." + table + " WHERE id IN ("
                + String.join(",", java.util.Collections.nCopies(ids.size(), "?")) + ")", rs -> {
            result.put(rs.getLong("id"), readAssetState(rs));
        }, ids.toArray());
        return result;
    }

    @Transactional
    public SemanticAssetReview submit(String type, Long assetId, String username, String note,
                                      OffsetDateTime windowStart, OffsetDateTime windowEnd) {
        String assetType = normalizeType(type);
        if (assetId == null) throw new IllegalArgumentException("资产 ID 不能为空");
        if (!StringUtils.hasText(note) || note.trim().length() < 5) throw new IllegalArgumentException("变更说明至少需要 5 个字符");
        AssetState asset = assetState(assetType, assetId);
        if (asset == null) throw new IllegalArgumentException("语义资产不存在");
        if (!"draft".equals(asset.status())) throw new IllegalStateException("只有草稿版本可以提交评审");
        if (windowStart != null && windowEnd != null && !windowEnd.isAfter(windowStart)) throw new IllegalArgumentException("发布窗口结束时间必须晚于开始时间");
        if (asset.updatedAt() != null) {
            jdbc.update("UPDATE metadata.semantic_asset_review SET status = 'withdrawn' WHERE asset_type = ? AND asset_id = ? AND status = 'pending' AND (requested_at IS NULL OR requested_at < ?)",
                    assetType, assetId, asset.updatedAt());
        }
        if (mapper.selectCount(new LambdaQueryWrapper<SemanticAssetReview>().eq(SemanticAssetReview::getAssetType, assetType).eq(SemanticAssetReview::getAssetId, assetId).eq(SemanticAssetReview::getVersionNo, asset.version()).eq(SemanticAssetReview::getStatus, "pending")) > 0) throw new IllegalStateException("该版本已有待评审申请");
        SemanticAssetReview review = new SemanticAssetReview(); review.setAssetType(assetType); review.setAssetId(assetId); review.setVersionNo(asset.version()); review.setStatus("pending"); review.setRequestedBy(username); review.setChangeNote(note.trim()); review.setPublishWindowStart(windowStart); review.setPublishWindowEnd(windowEnd);
        // PostgreSQL now() is transaction-start time and may precede a waited-for asset lock.
        review.setRequestedAt(jdbc.queryForObject("SELECT clock_timestamp()", OffsetDateTime.class));
        mapper.insert(review); return review;
    }

    @Transactional
    public SemanticAssetReview decide(Long id, String username, boolean approve, String comment,
                                      String expectedType, Long expectedAssetId) {
        String type = normalizeType(expectedType);
        // Asset first, then review: the same order as submit/publish and controller authorization.
        AssetState asset = assetState(type, expectedAssetId);
        SemanticAssetReview review = mapper.selectOne(new LambdaQueryWrapper<SemanticAssetReview>()
                .eq(SemanticAssetReview::getId, id).last("FOR UPDATE"));
        if (review == null) throw new IllegalArgumentException("评审申请不存在");
        if (!type.equals(review.getAssetType()) || !java.util.Objects.equals(expectedAssetId, review.getAssetId())) {
            throw new IllegalStateException("评审资产已变化，请刷新后重试");
        }
        if (asset == null || !"draft".equals(asset.status()) || !java.util.Objects.equals(asset.version(), review.getVersionNo())) {
            throw new IllegalStateException("评审不再对应当前草稿版本");
        }
        requireCurrentReview(asset, review);
        if (!"pending".equals(review.getStatus())) throw new IllegalStateException("只有待评审申请可以审批");
        if (username.equals(review.getRequestedBy())) throw new IllegalStateException("提交人不能审批自己的变更");
        if (!StringUtils.hasText(comment)) throw new IllegalArgumentException("审批意见不能为空");
        review.setStatus(approve ? "approved" : "rejected"); review.setReviewedBy(username); review.setReviewComment(comment.trim()); review.setReviewedAt(OffsetDateTime.now()); mapper.updateById(review); return review;
    }

    @Transactional
    public SemanticAssetReview requireApproved(String type, Long assetId, Integer version) {
        String assetType = normalizeType(type);
        AssetState asset = assetState(assetType, assetId);
        if (asset == null || !"draft".equals(asset.status()) || !java.util.Objects.equals(version, asset.version())) {
            throw new IllegalStateException("评审不再对应当前草稿版本");
        }
        SemanticAssetReview review = mapper.selectOne(new LambdaQueryWrapper<SemanticAssetReview>().eq(SemanticAssetReview::getAssetType, assetType).eq(SemanticAssetReview::getAssetId, assetId).eq(SemanticAssetReview::getVersionNo, version).eq(SemanticAssetReview::getStatus, "approved").orderByDesc(SemanticAssetReview::getReviewedAt).last("LIMIT 1"));
        if (review == null) throw new IllegalStateException("当前版本尚未通过审批");
        requireCurrentReview(asset, review);
        OffsetDateTime now = OffsetDateTime.now(); if (review.getPublishWindowStart() != null && now.isBefore(review.getPublishWindowStart())) throw new IllegalStateException("尚未到达发布窗口"); if (review.getPublishWindowEnd() != null && now.isAfter(review.getPublishWindowEnd())) throw new IllegalStateException("发布窗口已结束"); return review;
    }

    /** Called while the asset row is locked; only live approvals can be consumed. */
    @Transactional public void markPublished(Long id) {
        if (jdbc.update("UPDATE metadata.semantic_asset_review SET status = 'published', published_at = clock_timestamp() WHERE id = ? AND status = 'approved'", id) != 1) {
            throw new IllegalStateException("审批状态已变化，请刷新后重试");
        }
    }

    @Transactional public void withdrawOpen(String type, Long assetId) {
        jdbc.update("UPDATE metadata.semantic_asset_review SET status = 'withdrawn' WHERE asset_type = ? AND asset_id = ? AND status IN ('pending', 'approved')",
                normalizeType(type), assetId);
    }

    private void requireCurrentReview(AssetState asset, SemanticAssetReview review) {
        if (asset.updatedAt() != null && (review.getRequestedAt() == null || asset.updatedAt().isAfter(review.getRequestedAt()))) {
            throw new IllegalStateException("草稿已在申请评审后修改，请重新提交评审");
        }
    }
    public SemanticAssetReview require(Long id) { SemanticAssetReview review = mapper.selectById(id); if (review == null) throw new IllegalArgumentException("评审申请不存在"); return review; }
    private String normalizeType(String type) { if (!StringUtils.hasText(type)) throw new IllegalArgumentException("资产类型不能为空"); String value = type.trim().toLowerCase(Locale.ROOT); if (!TYPES.contains(value)) throw new IllegalArgumentException("不支持的语义资产类型"); return value; }
    private AssetState assetState(String type, Long id) {
        return jdbc.query("SELECT business_domain_id, status, version, updated_at FROM metadata."
                + type + " WHERE id = ? FOR UPDATE", rs -> rs.next() ? readAssetState(rs) : null, id);
    }

    private static AssetState readAssetState(java.sql.ResultSet row) throws java.sql.SQLException {
        return new AssetState(row.getObject("business_domain_id", Long.class), row.getString("status"),
                row.getInt("version"), row.getObject("updated_at", OffsetDateTime.class));
    }

    public record AssetState(Long domainId, String status, Integer version, OffsetDateTime updatedAt) {
        public boolean matchesDraft(SemanticAssetReview review) {
            return "draft".equals(status) && version.equals(review.getVersionNo())
                    && !"withdrawn".equals(review.getStatus()) && !"published".equals(review.getStatus())
                    && review.getRequestedAt() != null && updatedAt != null && !review.getRequestedAt().isBefore(updatedAt);
        }
    }
}
