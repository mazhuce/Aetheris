import { Button, Space } from 'antd'
import { Link } from 'react-router-dom'
import { ExportOutlined } from '@ant-design/icons'
import type { NavModule } from '@/constants/navigation'
import { useNavigation } from '@/contexts/NavigationContext'

// 只从当前账号已解析出的数据工作区菜单中挑选。题面文字不能指定跳转地址。
function relevantKeys(code: string) {
  switch (code) {
    case 'de-l2-03':
    case 'de-l2-05':
    case 'de-l2-06':
    case 'l4-incremental-snapshot':
      return ['assets-tables', 'development-spark', 'governance-quality']
    case 'de-l2-08':
    case 'metrics-l2-01':
    case 'metrics-l2-03':
    case 'dg-l3-01':
    case 'l4-quality-baseline':
      return ['assets-tables', 'governance-quality']
    case 'ops-l3-05':
    case 'ops-l3-06':
      return ['development-flink', 'operations-tasks']
    case 'ops-l2-02':
      return ['governance-lineage', 'development-workflows']
    case 'ops-l2-01':
    case 'ops-l2-05':
      return ['development-scheduling', 'operations-tasks']
    case 'ops-l3-01':
    case 'l5-metric-review':
      return ['assets-metrics']
    case 'dg-l2-02':
    case 'metrics-l2-02':
      return ['governance-lineage', 'governance-metadata']
  }
  if (code.startsWith('ops-') || code.startsWith('l6-')) return ['operations-tasks', 'development-workflows']
  if (code.startsWith('dg-l1-')) return ['governance-quality', 'assets-tables']
  if (code.startsWith('dg-')) return ['governance-metadata', 'assets-tables']
  if (code.startsWith('metrics-') || code.startsWith('da-')) return ['assets-metrics', 'assets-tables']
  return ['assets-tables']
}

export function workspaceTools(code: string, modules: NavModule[]) {
  const granted = modules.flatMap((module) => module.children)
  return ['development-sql', ...relevantKeys(code)].flatMap((key) =>
    granted.filter((item) => item.key === key && item.status === 'available')
  )
}

export default function WorkspaceTools({ code }: { code: string }) {
  const { platformModules, accessPending, accessUnavailable, retryAccess } = useNavigation('/learning')
  if (accessPending) return null
  if (accessUnavailable) return (
    <div className="learn-tool-help">
      暂时无法读取数据工作区权限，仍可在这里练习。
      <Button type="link" size="small" onClick={retryAccess}>重试</Button>
    </div>
  )
  const tools = workspaceTools(code, platformModules)
  if (!tools.length) return null
  return (
    <section className="learn-tools" aria-label="数据工作区">
      <Space wrap size={[16, 6]}>
        <strong>数据工作区</strong>
        {tools.map((item) => (
          <Link key={item.key} to={item.path} target="_blank" rel="noopener noreferrer">
            {item.key === 'development-sql' ? '只读查数' : item.label} <ExportOutlined />
          </Link>
        ))}
      </Space>
      <p className="learn-tool-help">在新标签页打开已授权的工具。练习数据不会带过去，回到本页提交。</p>
    </section>
  )
}
