package com.aetheris.auth.service;

import com.aetheris.auth.entity.AuthUser;
import com.aetheris.auth.entity.ResourceGrant;
import com.aetheris.auth.mapper.RbacRoleMapper;
import com.aetheris.auth.mapper.ResourceGrantMapper;
import com.aetheris.auth.mapper.UserGroupMapper;
import com.aetheris.auth.mapper.UserRoleMapper;
import com.aetheris.auth.model.DataScope;
import com.aetheris.auth.rbac.RbacConstants;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 权限决策引擎：auth-service 内唯一的权限判定实现。
 *
 * <p>判定输入只有"已认证的 username + 资源/动作 + 上下文"，与浏览器传来的任何
 * 请求头无关。判定规则：
 *
 * <ol>
 *   <li>账号不存在或禁用：一律拒绝。</li>
 *   <li>写类动作：仅由授权（用户/用户组/角色授权）或系统角色权限集合允许，
 *       admin 通过 sys_admin 角色持全量权限表达，viewer 无任何写权限。</li>
 *   <li>读动作也必须有显式授权；撤销最后一条授权后仍拒绝，不回退 viewer 全读。</li>
 *   <li>资源层级继承：domain 授权覆盖域内 table/model/dimension/metric，
 *      workspace 授权覆盖 dataset/dashboard/data_service。</li>
 * </ol>
 */
@Service
public class PermissionDecisionService {

    private final AuthUserService authUserService;
    private final ResourceGrantMapper grantMapper;
    private final UserGroupMapper userGroupMapper;
    private final UserRoleMapper userRoleMapper;
    private final RbacRoleMapper rbacRoleMapper;

    public PermissionDecisionService(
            AuthUserService authUserService,
            ResourceGrantMapper grantMapper,
            UserGroupMapper userGroupMapper,
            UserRoleMapper userRoleMapper,
            RbacRoleMapper rbacRoleMapper) {
        this.authUserService = authUserService;
        this.grantMapper = grantMapper;
        this.userGroupMapper = userGroupMapper;
        this.userRoleMapper = userRoleMapper;
        this.rbacRoleMapper = rbacRoleMapper;
    }

    /** 单个权限判定结果。 */
    public record Decision(boolean allowed, String reason) {
        public static final Decision ALLOWED = new Decision(true, null);

        public static Decision denied(String reason) {
            return new Decision(false, reason);
        }
    }

    /** 列表可见性：ALL=全部可见，IDS=仅限列出的 id，OPAQUE=需逐条判定（如表级授权）。 */
    public enum Mode { ALL, IDS, OPAQUE }

    public record Visibility(Mode mode, List<Long> ids) {
    }

    /**
     * 核心判定。
     *
     * @param ctx 数据范围上下文，键为 domainId/domainCode/tableId/fieldId/
     *            metricId/workspaceId/datasetId/dashboardId
     */
    public Decision check(String username, String resourceType, Long resourceId,
                          String action, Map<String, String> ctx) {
        AuthUser user = authUserService.findByUsername(username).orElse(null);
        if (user == null || !"active".equals(user.getStatus())) {
            return Decision.denied("账号不存在或已禁用");
        }

        List<ScopedGrant> grants = loadGrants(user.getId());

        if (grantsAllow(action, resourceType, resourceId, ctx, grants)) {
            return Decision.ALLOWED;
        }
        if (systemRoleAllows(user.getRole(), resourceType, action)) {
            return Decision.ALLOWED;
        }
        return Decision.denied("没有 " + resourceType + "." + action + " 权限");
    }

    /** 批量资源判定：一次加载主体授权，避免列表过滤为每个 id 重复访问数据库。 */
    public Set<Long> allowedIds(String username, String resourceType, String action,
                                Map<Long, Map<String, String>> resourceContexts) {
        if (resourceContexts == null || resourceContexts.isEmpty()) return Set.of();
        AuthUser user = authUserService.findByUsername(username).orElse(null);
        if (user == null || !"active".equals(user.getStatus())) return Set.of();
        List<ScopedGrant> grants = loadGrants(user.getId());
        boolean roleDefault = systemRoleAllows(user.getRole(), resourceType, action);
        Set<Long> allowed = new HashSet<>();
        for (Map.Entry<Long, Map<String, String>> item : resourceContexts.entrySet()) {
            if (roleDefault || grantsAllow(action, resourceType, item.getKey(), item.getValue(), grants)) {
                allowed.add(item.getKey());
            }
        }
        return allowed;
    }

    /**
     * 计算某资源类型在某动作下的可见范围（用于列表过滤）。
     *
     * <p>只枚举可确定性收敛的授权：授权挂在资源链的"根"（domain 链的根是 domain，
     * dataset/dashboard/data_service 链的根是 workspace）时给出可选的根级 id 列表；
     * 子资源级（如 metric/table 限定 id）或非根级 data_scope 无法反推出根级 id
     * 集合时返回 OPAQUE，调用方逐条调用 /check 判定。
     */
    public Visibility visibility(String username, String resourceType, String action) {
        AuthUser user = authUserService.findByUsername(username).orElse(null);
        if (user == null || !"active".equals(user.getStatus())) {
            return new Visibility(Mode.IDS, List.of());
        }
        return visibility(user, loadGrants(user.getId()), resourceType, action);
    }

    /** 导航仅获得资源类型，具体数据与操作仍由各业务服务判断。 */
    public Set<String> navigationResources(String username) {
        AuthUser user = authUserService.findByUsername(username).orElse(null);
        if (user == null || !"active".equals(user.getStatus())) return Set.of();
        List<ScopedGrant> grants = loadGrants(user.getId());
        Set<String> resourceTypes = new HashSet<>();
        RbacConstants.SERVICE_RESOURCES.values().forEach(resourceTypes::addAll);
        resourceTypes.add("query_audit");
        return resourceTypes.stream().filter(type -> java.util.stream.Stream.of("view", "query").anyMatch(action -> {
            Visibility hint = visibility(user, grants, type, action);
            return hint.mode() != Mode.IDS || !hint.ids().isEmpty();
        })).collect(java.util.stream.Collectors.toUnmodifiableSet());
    }

    private Visibility visibility(AuthUser user, List<ScopedGrant> grants, String resourceType, String action) {
        if (systemRoleAllows(user.getRole(), resourceType, action)) return new Visibility(Mode.ALL, List.of());
        List<String> chain = RbacConstants.lineage(resourceType);
        String root = chain.get(chain.size() - 1);

        Set<Long> ids = new HashSet<>();
        boolean narrowed = false;
        for (ScopedGrant scoped : grants) {
            ResourceGrant grant = scoped.grant();
            if (grant.getDataScope() != null && grant.getDataScope().isEmpty()) continue;
            if (!chain.contains(grant.getResourceType()) || !supports(scoped, resourceType, action)) {
                continue;
            }
            if (grant.getResourceId() == null
                    && (grant.getDataScope() == null || grant.getDataScope().isEmpty())) {
                return new Visibility(Mode.ALL, List.of());
            }
            narrowed = true;
            if (!root.equals(grant.getResourceType())) {
                return new Visibility(Mode.OPAQUE, List.of());
            }
            if (grant.getResourceId() != null && grant.getDataScope() != null && !grant.getDataScope().isEmpty()) {
                // Both constraints are conjunctive. A union of their IDs would
                // leak rows that fail the concrete /check decision.
                return new Visibility(Mode.OPAQUE, List.of());
            }
            if (grant.getResourceId() != null) {
                ids.add(grant.getResourceId());
            }
            DataScope scope = grant.getDataScope();
            if (scope != null && !scope.isEmpty()) {
                if (!root.equals(scope.getKind())) {
                    return new Visibility(Mode.OPAQUE, List.of());
                }
                if (scope.getValues() != null) {
                    for (String value : scope.getValues()) {
                        // A domain code cannot be represented as an ID set. Dropping it
                        // would turn a valid grant into an empty or incomplete list.
                        try { ids.add(Long.parseLong(value)); }
                        catch (NumberFormatException code) { return new Visibility(Mode.OPAQUE, List.of()); }
                    }
                }
            }
        }

        if (!narrowed) {
            return new Visibility(Mode.IDS, List.of());
        }
        return new Visibility(Mode.IDS, new ArrayList<>(ids));
    }

    /**
     * 网关粗粒度写入口判定：service 为 gateway 路由前缀的粗粒度命名
     * （metadata/serving/workflow/quality/ingestion/governance/system）。
     */
    public Decision mayMutate(String username, String service) {
        AuthUser user = authUserService.findByUsername(username).orElse(null);
        if (user == null || !"active".equals(user.getStatus())) {
            return Decision.denied("账号不存在或已禁用");
        }
        if (hasCode(user, "service." + service + ".admin")) {
            return Decision.ALLOWED;
        }
        List<String> owned = RbacConstants.SERVICE_RESOURCES.getOrDefault(service, List.of());
        if (owned.isEmpty()) {
            return Decision.denied("没有 " + service + " 服务的写权限");
        }
        Set<String> writeActions = RbacConstants.WRITE_ACTIONS;
        for (ScopedGrant scoped : loadGrants(user.getId())) {
            ResourceGrant grant = scoped.grant();
            if (scoped.roleCodes() == null) {
                if (owned.contains(grant.getResourceType())
                        && grant.getActions() != null
                        && grant.getActions().stream().anyMatch(writeActions::contains)) {
                    return Decision.ALLOWED;
                }
            } else if (owned.contains(grant.getResourceType())) {
                for (String code : scoped.roleCodes()) {
                    int dot = code.lastIndexOf('.');
                    if (dot > 0
                            && owned.contains(code.substring(0, dot))
                            && writeActions.contains(code.substring(dot + 1))) {
                        return Decision.ALLOWED;
                    }
                }
            }
        }
        return Decision.denied("没有 " + service + " 服务的写权限");
    }

    /** 系统级管理入口（用户管理、审计日志、权限管理页面）判定。 */
    public Decision mayManage(String username) {
        AuthUser user = authUserService.findByUsername(username).orElse(null);
        if (user == null || !"active".equals(user.getStatus())) {
            return Decision.denied("账号不存在或已禁用");
        }
        return hasCode(user, RbacConstants.PERMISSION_SERVICE_ADMIN)
                ? Decision.ALLOWED
                : Decision.denied("没有系统管理权限");
    }

    // ------------------------------------------------------------------
    // 内部实现
    // ------------------------------------------------------------------

    private static final Set<String> SYSTEM_ALLOWED_CODES = Set.of(
            "domain.view",
            "table.view", "table.query",
            "field.view", "field.query",
            "model.view", "dimension.view",
            "metric.view", "metric.query",
            "dataset.view", "dataset.query",
            "dashboard.view",
            "data_service.view", "data_service.execute",
            "datasource.view", "datasource.query"
    );

    /** 带角色权限码的授权：用户/用户组授权 roleCodes 为 null，角色授权携带其权限码。 */
    private record ScopedGrant(ResourceGrant grant, Set<String> roleCodes) {
    }

    /** 汇总某用户的全部启用授权：直接授权 + 所在组授权 + 所绑定角色的授权。 */
    private List<ScopedGrant> loadGrants(Long userId) {
        List<ScopedGrant> result = new ArrayList<>();
        for (ResourceGrant grant : grantMapper.selectEnabledFor("user", userId)) {
            result.add(new ScopedGrant(grant, null));
        }
        for (Long groupId : userGroupMapper.selectGroupIdsOfUser(userId)) {
            for (ResourceGrant grant : grantMapper.selectEnabledFor("group", groupId)) {
                result.add(new ScopedGrant(grant, null));
            }
        }
        for (Long roleId : userRoleMapper.selectRoleIdsOfUser(userId)) {
            Set<String> codes = new HashSet<>(rbacRoleMapper.selectPermissionCodes(roleId));
            for (ResourceGrant grant : grantMapper.selectEnabledFor("role", roleId)) {
                result.add(new ScopedGrant(grant, codes));
            }
        }
        return result;
    }

    private boolean grantsAllow(String action, String resourceType, Long resourceId,
                                Map<String, String> ctx, List<ScopedGrant> grants) {
        for (ScopedGrant scoped : grants) {
            if (grantAllows(scoped, action, resourceType, resourceId, ctx)) {
                return true;
            }
        }
        return false;
    }

    /**
     * 单条授权是否放行 (resourceType, resourceId, action) @ ctx。
     * 角色授权以角色权限码为准（沿资源层级继承），用户/用户组授权以授权自身 actions 为准。
     */
    private boolean grantAllows(ScopedGrant scoped, String action, String resourceType,
                                Long resourceId, Map<String, String> ctx) {
        ResourceGrant grant = scoped.grant();
        if (!RbacConstants.lineage(resourceType).contains(grant.getResourceType())) {
            return false;
        }
        if (scoped.roleCodes() == null) {
            if (grant.getActions() == null || !grant.getActions().contains(action)) {
                return false;
            }
        } else if (!roleSupports(scoped.roleCodes(), resourceType, action)) {
            return false;
        }
        return scopeAllows(grant, resourceType, resourceId, ctx);
    }

    private boolean supports(ScopedGrant scoped, String resourceType, String action) {
        return scoped.roleCodes() == null
                ? scoped.grant().getActions() != null && scoped.grant().getActions().contains(action)
                : roleSupports(scoped.roleCodes(), resourceType, action);
    }

    /** 授权范围（resource_id / data_scope）与请求目标是否匹配。 */
    private boolean scopeAllows(ResourceGrant grant, String resourceType,
                                Long resourceId, Map<String, String> ctx) {
        if (!grant.getResourceType().equals(resourceType)) {
            return ancestorScopeAllows(grant, ctx);
        }
        if (grant.getResourceId() != null && !grant.getResourceId().equals(resourceId)) {
            return false;
        }
        return grant.getDataScope() == null || scopeMatches(grant.getDataScope(), ctx);
    }

    private boolean ancestorScopeAllows(ResourceGrant grant, Map<String, String> ctx) {
        String contextKey = switch (grant.getResourceType()) {
            case "domain" -> "domainId";
            case "workspace" -> "workspaceId";
            case "table" -> "tableId";
            default -> null;
        };
        if (contextKey == null) {
            return false;
        }
        if (grant.getResourceId() != null) {
            String value = ctx == null ? null : ctx.get(contextKey);
            if (value == null || !String.valueOf(grant.getResourceId()).equals(value)) {
                return false;
            }
        }
        return grant.getDataScope() == null || scopeMatches(grant.getDataScope(), ctx);
    }

    /** data_scope 与上下文匹配：scope.kind 决定读取 ctx 的哪个键。 */
    private boolean scopeMatches(DataScope scope, Map<String, String> ctx) {
        if (scope == null) {
            return ctx == null;
        }
        if (scope.isEmpty()) {
            return false;
        }
        if (ctx == null) {
            return false;
        }
        String searched = switch (scope.getKind()) {
            case "domain" -> ctx.get("domainId");
            case "table" -> ctx.get("tableId");
            case "field" -> ctx.get("fieldId");
            case "metric" -> ctx.get("metricId");
            case "workspace" -> ctx.get("workspaceId");
            case "dataset" -> ctx.get("datasetId");
            case "dashboard" -> ctx.get("dashboardId");
            default -> null;
        };
        boolean matched = searched != null && scope.getValues().contains(searched);
        // domain 同时允许按 code（如 electronic_commerce）匹配
        if (!matched && "domain".equals(scope.getKind())) {
            String domainCode = ctx.get("domainCode");
            matched = domainCode != null && scope.getValues().contains(domainCode);
        }
        return matched;
    }

    /** 该用户是否存在针对 resourceType（含祖先）的带范围读授权 → 读权限被收窄。 */
    private boolean isNarrowed(String resourceType, List<ScopedGrant> grants) {
        Set<String> chain = new HashSet<>(RbacConstants.lineage(resourceType));
        for (ScopedGrant scoped : grants) {
            ResourceGrant grant = scoped.grant();
            if (!chain.contains(grant.getResourceType()) || !readRelevant(scoped, resourceType)) {
                continue;
            }
            if (grant.getResourceId() != null
                    || (grant.getDataScope() != null && !grant.getDataScope().isEmpty())) {
                return true;
            }
        }
        return false;
    }

    /** 角色权限沿资源层级是否支持某动作。 */
    private boolean roleSupports(Set<String> roleCodes, String resourceType, String action) {
        for (String rt : RbacConstants.lineage(resourceType)) {
            if (roleCodes.contains(rt + "." + action)) {
                return true;
            }
        }
        return false;
    }

    private boolean roleSupportsRead(Set<String> roleCodes, String resourceType) {
        return roleSupports(roleCodes, resourceType, "view")
                || roleSupports(roleCodes, resourceType, "query");
    }

    /** 授权是否携带目标资源类型的读动作：用户/用户组看 actions，角色看权限码。 */
    private boolean readRelevant(ScopedGrant scoped, String resourceType) {
        if (scoped.roleCodes() == null) {
            return scoped.grant().getActions() != null
                    && scoped.grant().getActions().stream()
                        .anyMatch(RbacConstants.READ_ACTIONS::contains);
        }
        return roleSupportsRead(scoped.roleCodes(), resourceType);
    }

    /** Only platform administrators have an implicit resource default. */
    private boolean systemRoleAllows(String role, String resourceType, String action) {
        if ("admin".equals(role)) {
            return true;
        }
        return false;
    }

    private boolean hasCode(AuthUser user, String code) {
        if ("admin".equals(user.getRole())) {
            return true;
        }
        for (Long roleId : userRoleMapper.selectRoleIdsOfUser(user.getId())) {
            if (rbacRoleMapper.selectPermissionCodes(roleId).contains(code)) {
                return true;
            }
        }
        return false;
    }

    private void addLong(Set<Long> target, String value) {
        try {
            target.add(Long.parseLong(value));
        } catch (NumberFormatException ignored) {
            // 非数字的 code 型范围值无法反推出 id 列表，忽略；此类情况会落入 OPAQUE 分支
        }
    }
}
