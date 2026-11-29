import { useEffect } from 'react'
import { Layout } from 'antd'
import { Link, Outlet, useLocation } from 'react-router-dom'
import TopNav from './components/TopNav'
import SubNav from './components/SubNav'
import { useNavigation } from '@/contexts/NavigationContext'
import { getAuthSnapshot } from '@/auth/authState'
import { recordRecentVisit } from '@/utils/recentVisits'
import { EmptyState, ErrorState } from '@/components/FeedbackState'

const { Content } = Layout

export default function BasicLayout() {
  const location = useLocation()
  const { findChild, denied, accessPending, accessUnavailable, retryAccess } = useNavigation(location.pathname)

  // 最近访问记录：仅记录导航配置中的真实功能页，编辑器/预览等深层路由不记
  useEffect(() => {
    const matched = findChild(location.pathname)
    const session = getAuthSnapshot()
    if (matched && matched.child.status === 'available') {
      recordRecentVisit(
        matched.child.path,
        matched.child.label,
        matched.module.label,
        session.status === 'authenticated' ? session.user.username : undefined
      )
    }
  }, [findChild, location.pathname])

  return (
    <Layout className="app-shell">
      <TopNav />
      <SubNav />
      <Content className="app-content">
        <div className="content-frame">
          <div className="route-stage" key={location.pathname}>
            {denied ? (accessPending ? <div className="route-loading">正在检查工作区权限…</div>
              : accessUnavailable ? <ErrorState title="暂未能确认数据工作区权限" description="权限服务暂时不可用。" onRetry={retryAccess} />
                : <EmptyState title="此页面需要数据工作区权限" action={<Link to="/learning/overview">返回学习首页</Link>} />) : <Outlet />}
          </div>
        </div>
      </Content>
    </Layout>
  )
}
