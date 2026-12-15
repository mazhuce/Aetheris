import { render, screen, fireEvent, act, waitFor } from '@testing-library/react'
import { NavigationProvider, useNavigation, useNavigationConfig } from './NavigationContext'
import { NAVIGATION_CONFIG_KEY } from '@/constants/navigation'

const identity = vi.hoisted(() => ({ role: 'admin' as 'admin' | 'viewer' }))
vi.mock('@/hooks/useAuthSession', () => ({
  useAuthSession: () => ({ status: 'authenticated', generation: 1, user: { role: identity.role, username: 'fixture' } })
}))
vi.mock('@/api/resourcePermissions', () => ({
  getNavigationAccess: vi.fn(async () => ({ resources: [], manage: false }))
}))

function Probe({ path }: { path: string }) {
  const { modules, denied, accessPending } = useNavigation(path)
  const { config, patchConfig, resetConfig } = useNavigationConfig()
  const labelsOf = (key: string) =>
    modules.find((module) => module.key === key)?.children.map((child) => child.label).join('|') ?? 'none'

  return (
    <div>
      <div data-testid="modules">{modules.map((module) => module.label).join('|')}</div>
      <div data-testid="assets">{labelsOf('assets')}</div>
      <div data-testid="development">{labelsOf('development')}</div>
      <div data-testid="gate">{denied ? accessPending ? 'pending' : 'denied' : 'open'}</div>
      <button onClick={() => patchConfig({ hiddenModules: [...config.hiddenModules, 'assets'] })}>hide-assets</button>
      <button onClick={() => patchConfig({ itemModule: { 'assets-metrics': 'development' } })}>move-metric</button>
      <button onClick={() => resetConfig()}>reset</button>
    </div>
  )
}

const renderProbe = (path = '/platform') =>
  render(
    <NavigationProvider>
      <Probe path={path} />
    </NavigationProvider>
  )

describe('NavigationProvider', () => {
  beforeEach(() => {
    localStorage.clear()
    identity.role = 'admin'
  })

  it('学习工作区只渲染学习、实训和求职目录', () => {
    renderProbe('/learning/overview')
    expect(screen.getByTestId('modules').textContent).not.toContain('工作台')
    expect(screen.getByTestId('modules').textContent).toContain('学习中心')
    expect(screen.getByTestId('modules').textContent).toContain('实战项目')
  })

  it('切换一级菜单后导航立即重算', () => {
    renderProbe()
    expect(screen.getByTestId('assets').textContent).not.toBe('none')

    act(() => {
      fireEvent.click(screen.getByText('hide-assets'))
    })

    expect(screen.getByTestId('assets').textContent).toBe('none')
    expect(screen.getByTestId('modules').textContent).not.toContain('数据资产')
  })

  it('改归属后二级项出现在新的一级菜单下', () => {
    renderProbe()
    expect(screen.getByTestId('development').textContent ?? '').not.toContain('指标资产')

    act(() => {
      fireEvent.click(screen.getByText('move-metric'))
    })

    expect(screen.getByTestId('development').textContent).toContain('指标资产')
  })

  it('学员可使用独立实训入口，真实数据开发菜单仍按授权显示', async () => {
    identity.role = 'viewer'
    renderProbe('/development/training/gmv')
    await waitFor(() => expect(screen.getByTestId('modules')).toHaveTextContent('数据工作区 · 实训'))
    expect(screen.getByTestId('gate')).toHaveTextContent('open')
    expect(screen.getByTestId('development')).not.toHaveTextContent('SQL 查询')
  })

  it('直接打开专业页面时等待权限检查，并阻止无授权用户', async () => {
    identity.role = 'viewer'
    renderProbe('/development/sql')
    expect(screen.getByTestId('gate').textContent).toBe('pending')
    await waitFor(() => expect(screen.getByTestId('gate').textContent).toBe('denied'))
  })

  it('配置写入本地存储，恢复默认后清空', () => {
    renderProbe()
    act(() => {
      fireEvent.click(screen.getByText('hide-assets'))
    })
    expect(localStorage.getItem(NAVIGATION_CONFIG_KEY)).toContain('assets')

    act(() => {
      fireEvent.click(screen.getByText('reset'))
    })
    expect(screen.getByTestId('assets').textContent).not.toBe('none')
  })
})
