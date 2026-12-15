import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from 'react'
import {
  NAVIGATION_CONFIG_KEY,
  gmvWorkspacePath,
  trainingModule,
  defaultNavigationConfig,
  canOpenPlatformItem,
  findChildIn,
  matchPlatformItem,
  flattenNavigation,
  normalizeNavigationConfig,
  resolveNavigation,
  type FlatNavItem,
  type NavChild,
  type NavModule,
  type NavigationAccess,
  type NavigationConfig,
  type UserRole
} from '@/constants/navigation'
import { useAuthSession } from '@/hooks/useAuthSession'
import { getNavigationAccess } from '@/api/resourcePermissions'

interface NavigationContextValue {
  config: NavigationConfig
  updateConfig: (next: NavigationConfig) => void
  patchConfig: (patch: Partial<NavigationConfig>) => void
  resetConfig: () => void
  granted: { generation: number; access: NavigationAccess | null } | null
  retryAccess: () => void
}

const NavigationConfigContext = createContext<NavigationContextValue | null>(null)

function readConfig(): NavigationConfig {
  try {
    const raw = localStorage.getItem(NAVIGATION_CONFIG_KEY)
    if (!raw) return defaultNavigationConfig()
    return normalizeNavigationConfig(JSON.parse(raw))
  } catch {
    return defaultNavigationConfig()
  }
}

/**
 * 菜单配置的唯一数据源。
 *
 * 配置保存在浏览器本地，改完立刻重算导航树，因此顶栏、二级导航、全局搜索
 * 与「最近访问」会同步变化。页面访问依据账号授权，菜单配置仅影响呈现。
 */
export function NavigationProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<NavigationConfig>(readConfig)
  const session = useAuthSession()
  const [granted, setGranted] = useState<NavigationContextValue['granted']>(null)
  const [accessRevision, setAccessRevision] = useState(0)
  const generation = session.generation
  const needsHints = session.status === 'authenticated' && session.user.role !== 'admin'

  useEffect(() => {
    if (!needsHints) return
    const controller = new AbortController()
    getNavigationAccess(controller.signal).then((access) => {
      if (!controller.signal.aborted) setGranted({ generation, access })
    }).catch(() => {
      if (!controller.signal.aborted) setGranted({ generation, access: null })
    })
    return () => controller.abort()
  }, [generation, needsHints, accessRevision])

  const retryAccess = useCallback(() => {
    setGranted(null)
    setAccessRevision((value) => value + 1)
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem(NAVIGATION_CONFIG_KEY, JSON.stringify(config))
    } catch {
      // 浏览器禁用本地存储时，配置仍在本会话内生效。
    }
  }, [config])

  // 同一浏览器的多个标签页之间保持同步，避免一处改了另一处还停在旧菜单。
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== NAVIGATION_CONFIG_KEY) return
      setConfig(readConfig())
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  const updateConfig = useCallback((next: NavigationConfig) => {
    setConfig(normalizeNavigationConfig(next))
  }, [])

  const patchConfig = useCallback((patch: Partial<NavigationConfig>) => {
    setConfig((current) => normalizeNavigationConfig({ ...current, ...patch }))
  }, [])

  const resetConfig = useCallback(() => {
    setConfig(defaultNavigationConfig())
  }, [])

  const value = useMemo(
    () => ({ config, updateConfig, patchConfig, resetConfig, granted, retryAccess }),
    [config, patchConfig, resetConfig, updateConfig, granted, retryAccess]
  )

  return <NavigationConfigContext.Provider value={value}>{children}</NavigationConfigContext.Provider>
}

/**
 * 读取菜单配置。未包裹 Provider 时（单测、局部预览）回落到出厂配置，
 * 避免把「缺 Provider」变成一屏白屏。
 */
export function useNavigationConfig(): NavigationContextValue {
  const value = useContext(NavigationConfigContext)
  if (value) return value
  return FALLBACK_VALUE
}

const FALLBACK_VALUE: NavigationContextValue = {
  config: defaultNavigationConfig(),
  updateConfig: () => undefined,
  patchConfig: () => undefined,
  resetConfig: () => undefined,
  granted: null,
  retryAccess: () => undefined
}

export interface ResolvedNavigation {
  role: UserRole
  modules: NavModule[]
  items: FlatNavItem[]
  platformModules: NavModule[]
  workspace: 'learning' | 'platform'
  accessPending: boolean
  accessUnavailable: boolean
  retryAccess: () => void
  denied: boolean
  findModule: (pathname: string) => NavModule | undefined
  findChild: (pathname: string) => { module: NavModule; child: NavChild } | undefined
}

/** 当前角色 + 当前配置下的导航树。 */
export function useNavigation(pathname = ''): ResolvedNavigation {
  const session = useAuthSession()
  const role: UserRole = session.status === 'authenticated' && session.user.role === 'admin' ? 'admin' : 'viewer'
  const { config, granted, retryAccess } = useNavigationConfig()
  const result = granted?.generation === session.generation ? granted : null
  const accessPending = session.status === 'authenticated' && role === 'viewer' && !result

  return useMemo(() => {
    const access = result?.access ?? { resources: [], manage: role === 'admin' }
    const matched = matchPlatformItem(pathname)
    const training = pathname === gmvWorkspacePath
    const workspace = training || pathname === '/platform' || !!matched || ((!pathname || pathname === '/settings' || pathname === '/account') && role === 'admin')
      ? 'platform' : 'learning'
    const platformModules = resolveNavigation(role, config, access, 'platform')
    const modules = training ? [trainingModule, ...platformModules]
      : workspace === 'platform' ? platformModules : resolveNavigation(role, config, access, 'learning')
    const items = flattenNavigation(modules)
    const findChild = (path: string) => findChildIn(modules, path)

    return {
      role,
      modules,
      items,
      workspace,
      platformModules,
      accessPending,
      accessUnavailable: role === 'viewer' && result?.access === null,
      retryAccess,
      denied: !!matched && workspace === 'platform' && !canOpenPlatformItem(matched.child, role, access),
      findChild,
      findModule: (pathname: string) => findChild(pathname)?.module
    }
  }, [result, accessPending, config, pathname, role, retryAccess])
}
