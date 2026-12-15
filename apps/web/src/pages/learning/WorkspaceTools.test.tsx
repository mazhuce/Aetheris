import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { NavigationProvider } from '@/contexts/NavigationContext'
import { getNavigationAccess } from '@/api/resourcePermissions'
import { defaultNavigationConfig, resolveNavigation } from '@/constants/navigation'
import WorkspaceTools, { workspaceTools } from './WorkspaceTools'
import { courseLessons } from './courseMap'
import { roleGuides, relatedProjects } from './roleGuide'
import { projectBriefs } from './projectBriefs'

vi.mock('@/hooks/useAuthSession', () => ({
  useAuthSession: () => ({ status: 'authenticated', generation: 1, user: { role: 'viewer', username: 'learner' } })
}))
vi.mock('@/api/resourcePermissions', () => ({ getNavigationAccess: vi.fn() }))

function viewer(resources: string[], hiddenItems: string[] = []) {
  return resolveNavigation('viewer', { ...defaultNavigationConfig(), hiddenItems }, { resources, manage: false }, 'platform')
}

describe('实训和数据工作区', () => {
  it('学习权限不授予业务数据访问权，并尊重已隐藏的工具', () => {
    expect(workspaceTools('de-l2-03', viewer([]))).toEqual([])
    expect(workspaceTools('de-l2-03', viewer(['datasource'], ['development-sql']))).toEqual([])
    expect(workspaceTools('de-l2-03', viewer(['datasource'])).map((tool) => tool.path)).toEqual(['/development/sql'])
  })

  it('同一账号在不同任务中只看到相关工具', () => {
    const modules = viewer(['table', 'workflow_task', 'quality_rule'])
    const keys = (code: string) => workspaceTools(code, modules).map((tool) => tool.key)
    expect(keys('de-l2-03')).toEqual(['assets-tables', 'development-spark', 'governance-quality'])
    expect(keys('ops-l3-06')).toEqual(['development-flink', 'operations-tasks'])
    expect(keys('dg-l2-02')).toEqual(['governance-lineage', 'governance-metadata'])
    expect(keys('ops-l2-01')).toEqual(['development-scheduling', 'operations-tasks'])
  })

  it('授权查询失败时可以单独重试，只在新标签打开可见的相关工具', async () => {
    vi.mocked(getNavigationAccess).mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ resources: ['table', 'datasource'], manage: false })
    render(
      <MemoryRouter initialEntries={['/learning/labs/de-l2-03?project=proj-gmv']}>
        <NavigationProvider><WorkspaceTools code="de-l2-03" /></NavigationProvider>
      </MemoryRouter>
    )
    const retry = await screen.findByRole('button', { name: '重试' })
    expect(screen.queryByRole('link')).toBeNull()
    fireEvent.click(retry)
    const sql = await screen.findByRole('link', { name: /只读查数/ })
    expect(sql).toHaveAttribute('href', '/development/sql')
    expect(sql).toHaveAttribute('target', '_blank')
    expect(sql).toHaveAttribute('rel', 'noopener noreferrer')
    expect(screen.getByRole('link', { name: /数据表/ })).toHaveAttribute('href', '/assets/tables')
    expect(screen.queryByRole('link', { name: /Spark|Flink|数据质量/ })).toBeNull()
    expect(screen.getByText(/练习数据不会带过去/)).toBeInTheDocument()
  })

  it('跨岗位选练对应实际课程，推荐覆盖八个项目且不会链接到未发布项目', () => {
    const labs = courseLessons.flatMap((lesson) => lesson.practice)
    const recommended = new Set<string>()
    for (const [path, role] of Object.entries(roleGuides)) {
      expect(labs.some((lab) => lab.path === path)).toBe(true)
      for (const id of role.chapters) {
        expect(courseLessons.some((lesson) => lesson.id === id)).toBe(true)
      }
      for (const [code] of role.electives) {
        expect(labs.some((lab) => lab.code === code && lab.path !== path)).toBe(true)
      }
      role.projects.forEach((code) => recommended.add(code))
      expect(relatedProjects(path, [])).toEqual([])
    }
    expect(recommended.size).toBe(8)
    expect([...recommended].sort()).toEqual(Object.keys(projectBriefs).sort())
  })
})
