import {
  allNavChildren,
  defaultNavigationConfig,
  defaultModuleOf,
  findChildIn,
  flattenNavigation,
  normalizeNavigationConfig,
  navModules,
  resolveNavigation
} from './navigation'

const keysOf = (modules: ReturnType<typeof resolveNavigation>) =>
  modules.flatMap((module) => module.children.map((child) => child.key))

describe('navigation defaults', () => {
  it('工作台属于数据工作区', () => {
    const modules = resolveNavigation('viewer', defaultNavigationConfig())
    expect(modules.some((module) => module.key === 'workbench')).toBe(false)

    const workbench = navModules.find((module) => module.key === 'workbench')
    expect(workbench?.children.map((child) => child.path)).toContain('/platform/overview')
    expect(workbench?.children.map((child) => child.path)).toContain('/workbench/todos')
  })

  it('学习首页是学习中心的第一个二级项', () => {
    const learning = navModules.find((module) => module.key === 'learning')
    expect(learning?.children[0]?.path).toBe('/learning/overview')
    expect(learning?.children[0]?.label).toBe('学习首页')
  })

  it('版本 1 的本地菜单顺序一次性迁移，把数据概览补到学习中心首位', () => {
    const legacy = defaultNavigationConfig()
    legacy.version = 1
    legacy.itemOrder.learning = ['learning-home', 'learning-admin', 'learning-mcp']
    const normalized = normalizeNavigationConfig(legacy)
    expect(normalized.version).toBe(2)
    expect(normalized.itemOrder.learning[0]).toBe('learning-overview')
  })

  it('版本 2 的配置尊重用户自己的二级排序', () => {
    const current = defaultNavigationConfig()
    current.itemOrder.learning = ['learning-home', 'learning-overview']
    const normalized = normalizeNavigationConfig(current)
    expect(normalized.itemOrder.learning.slice(0, 2)).toEqual(['learning-home', 'learning-overview'])
  })

  it('二级项 key 与路径全局唯一，避免菜单配置改归属时互相覆盖', () => {
    const children = allNavChildren()
    const keys = children.map((child) => child.key)
    const paths = children.map((child) => child.path)
    expect(new Set(keys).size).toBe(keys.length)
    expect(new Set(paths).size).toBe(paths.length)
  })

  it('只呈现已交付能力，规划项不进导航', () => {
    const modules = resolveNavigation('admin', defaultNavigationConfig())
    const children = modules.flatMap((module) => module.children)
    expect(children.length).toBeGreaterThan(0)
    expect(children.every((child) => child.status === 'available')).toBe(true)
    expect(children.some((child) => child.path === '/services/apis')).toBe(false)
  })
})

describe('learner information architecture', () => {
  it('无平台授权的用户只有学习、项目和求职入口', () => {
    const modules = resolveNavigation('viewer', defaultNavigationConfig())

    expect(modules.map((module) => module.key)).toEqual(['learning', 'practice', 'career'])

    const career = modules.find((module) => module.key === 'career')
    expect(career?.children.map((child) => child.path)).toContain('/learning/portfolio')

    expect(career?.children.map((child) => child.path)).toEqual(['/learning/interview', '/learning/knowledge', '/learning/portfolio'])
  })

  it('viewer 不再看到运营工具，admin 仍可见', () => {
    const viewer = resolveNavigation('viewer', defaultNavigationConfig())
    const admin = resolveNavigation('admin', defaultNavigationConfig())

    expect(keysOf(viewer)).not.toContain('learning-admin')
    expect(keysOf(viewer)).not.toContain('learning-mcp')
    expect(keysOf(admin)).toEqual(expect.arrayContaining(['learning-admin', 'learning-mcp']))
  })

  it('实训只使用学习任务路由，数据开发保留专业子目录', () => {
    const viewer = resolveNavigation('viewer', defaultNavigationConfig())
    const admin = resolveNavigation('admin', defaultNavigationConfig())

    expect(viewer.find((module) => module.key === 'practice')?.children.map((child) => child.path))
      .toEqual(['/learning/projects'])
    expect(findChildIn(viewer, '/learning/labs/de-l1-01')?.child.key).toBe('learning-home')
    expect(findChildIn(viewer, '/learning/projects/proj-gmv')?.child.key).toBe('practice-projects')
    expect(findChildIn(viewer, '/learning/tasks')).toBeUndefined()
    expect(admin.find((module) => module.key === 'development')?.label).toBe('数据开发')
  })

  it('授权账号保留多个能访问的二级页面，课程管理按管理授权单独判断', () => {
    const modules = resolveNavigation('viewer', defaultNavigationConfig(), { resources: ['table'], manage: false }, 'platform')
    expect(keysOf(modules)).toEqual(expect.arrayContaining(['governance-metadata', 'governance-lineage', 'assets-tables']))
    expect(keysOf(modules)).not.toContain('development-sql')
    expect(keysOf(modules)).not.toContain('learning-admin')
    const manager = resolveNavigation('viewer', defaultNavigationConfig(), { resources: [], manage: true }, 'platform')
    expect(keysOf(manager)).toContain('learning-admin')
    expect(keysOf(manager)).not.toContain('admin-users')
  })
})

describe('navigation role gating', () => {
  it('viewer 看不到管理员专属入口，admin 能看到', () => {
    const viewer = resolveNavigation('viewer', defaultNavigationConfig())
    const admin = resolveNavigation('admin', defaultNavigationConfig())

    expect(keysOf(viewer)).not.toContain('admin-users')
    expect(keysOf(admin)).toContain('admin-users')
    expect(keysOf(viewer)).not.toContain('operations-audit')
    expect(keysOf(admin)).toContain('operations-audit')
  })

  it('没有任何可见二级项的一级菜单会被自动收起', () => {
    const config = defaultNavigationConfig()
    const modules = resolveNavigation('viewer', { ...config, hiddenItems: allNavChildren().map((child) => child.key) })
    expect(modules).toHaveLength(0)
  })
})

describe('navigation overrides', () => {
  it('可以把二级项改挂到另一个一级菜单', () => {
    const config = defaultNavigationConfig()
    config.itemModule = { 'assets-metrics': 'modeling' }

    const modules = resolveNavigation('admin', config)
    const modeling = modules.find((module) => module.key === 'modeling')
    const assets = modules.find((module) => module.key === 'assets')

    expect(modeling?.children.map((child) => child.key)).toContain('assets-metrics')
    expect(assets?.children.map((child) => child.key)).not.toContain('assets-metrics')
  })

  it('隐藏的二级项不再出现在导航与全局搜索里', () => {
    const config = defaultNavigationConfig()
    config.hiddenItems = ['analytics-history']

    const modules = resolveNavigation('admin', config)
    expect(keysOf(modules)).not.toContain('analytics-history')
    expect(flattenNavigation(modules).some((item) => item.path === '/analytics/history')).toBe(false)
  })

  it('隐藏的一级菜单连同其二级项一起消失', () => {
    const config = defaultNavigationConfig()
    config.hiddenModules = ['analytics']

    const modules = resolveNavigation('admin', config)
    expect(modules.some((module) => module.key === 'analytics')).toBe(false)
    expect(keysOf(modules)).not.toContain('analytics-query')
  })

  it('可以按 moduleOrder 调整一级顺序', () => {
    const config = defaultNavigationConfig()
    config.moduleOrder = ['admin', 'development', ...config.moduleOrder.filter((key) => key !== 'admin' && key !== 'development')]

    const modules = resolveNavigation('admin', config)
    expect(modules[0].key).toBe('admin')
    expect(modules[1].key).toBe('development')
  })

  it('数据工作区默认有工作台', () => {
    const config = defaultNavigationConfig()
    const modules = resolveNavigation('admin', config)
    expect(modules.some((module) => module.key === 'workbench')).toBe(true)
  })

  it('同一项不能通过本地配置移出原来的工作区', () => {
    const config = defaultNavigationConfig()
    config.itemModule = { 'assets-metrics': 'practice', 'career-interview': 'assets' }
    const platform = resolveNavigation('admin', config)
    const learning = resolveNavigation('admin', config, undefined, 'learning')
    expect(platform.find((module) => module.key === 'assets')?.children.some((child) => child.key === 'assets-metrics')).toBe(true)
    expect(learning.find((module) => module.key === 'career')?.children.some((child) => child.key === 'career-interview')).toBe(true)
  })
})

describe('navigation config normalization', () => {
  it('丢弃未知模块与未知二级项，缺失字段回落到出厂值', () => {
    const normalized = normalizeNavigationConfig({
      hiddenModules: ['not-a-module', 'analytics'],
      hiddenItems: ['analytics-query'],
      itemModule: { 'assets-metrics': 'not-a-module' },
      moduleOrder: ['learning']
    })

    expect(normalized.hiddenModules).toEqual(['analytics'])
    expect(normalized.itemModule).toEqual({})
    expect(normalized.moduleOrder[0]).toBe('learning')
    // 未在顺序表里出现的一级菜单补在末尾，保证不丢菜单
    expect(normalized.moduleOrder).toHaveLength(navModules.length)
    expect(new Set(normalized.moduleOrder).size).toBe(navModules.length)
  })

  it('出厂归属与配置里的覆盖值互不影响', () => {
    const normalized = normalizeNavigationConfig({ itemModule: { 'assets-metrics': 'governance' } })
    expect(normalized.itemModule['assets-metrics']).toBe('governance')
    expect(defaultModuleOf('assets-metrics')).toBe('assets')
  })
})
