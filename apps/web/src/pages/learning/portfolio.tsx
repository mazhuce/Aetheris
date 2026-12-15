import { projectBriefs } from './projectBriefs'
import { useEffect, useRef, useState } from 'react'
import { Button, Col, Row, Space, Table, Tag, Typography } from 'antd'
import type { TableColumnsType } from 'antd'
import { Link } from 'react-router-dom'
import { CheckCircleOutlined, DownloadOutlined, ProjectOutlined, ReloadOutlined, SafetyCertificateOutlined, TrophyOutlined } from '@ant-design/icons'
import PageHeader from '@/components/PageHeader'
import DataSurface from '@/components/DataSurface'
import StatCard from '@/components/StatCard'
import { ErrorState, LoadingState } from '@/components/FeedbackState'
import { getLearningPath, getProgress, listLearningPaths, listProjects, trackLearningEvent, type ProgressView, type ProjectView } from '@/api/learning'
import { useAuthSession } from '@/hooks/useAuthSession'
import { readGmvWorkspace } from '@/api/gmvWorkspace'
import { gmvWorkspacePath } from '@/constants/navigation'
import { formatDateTime } from '@/utils/format'
import { nextStep, projectPath, projectStepLabel } from '../development/sql/gmvFlow'
import { buildPortfolioMarkdown, type LabEvidence } from './portfolioExport'
import { buildGmvEvidence, type GmvEvidence } from './gmvEvidence'
import GmvResume from './GmvResume'
import './portfolio.css'

interface PortfolioData {
  progress: ProgressView
  projects: ProjectView[]
  labEvidence: LabEvidence[]
  gmvRevision?: number
  gmvEvidence?: GmvEvidence
  expired?: boolean
}

export default function LearningPortfolioPage() {
  const session = useAuthSession()
  return <Portfolio key={session.generation} username={session.status === 'authenticated' ? session.user.username : undefined} />
}

function Portfolio({ username }: { username?: string }) {
  const [snapshot, setSnapshot] = useState<PortfolioData>()
  const [loading, setLoading] = useState(true)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<string>()
  const [revision, setRevision] = useState(0)
  const request = useRef<AbortController>()
  const refresh = () => setRevision((value) => value + 1)

  useEffect(() => {
    const page = new AbortController()
    request.current = page
    setSnapshot(undefined)
    setLoading(true)
    setError(undefined)
    void (async () => {
      const [nextProgress, nextProjects, paths] = await Promise.all([
        getProgress(), listProjects(), listLearningPaths()
      ])
      if (page.signal.aborted) return
      const gmv = nextProjects.find((project) => project.code === 'proj-gmv')
      const [details, workspace] = await Promise.all([
        Promise.all(paths.map(async (path) => ({ path, detail: await getLearningPath(path.code, page.signal) }))),
        gmv?.workspaceStep ? readGmvWorkspace(page.signal) : undefined
      ])
      if (page.signal.aborted) return
      const gmvEvidence = workspace && buildGmvEvidence(workspace)
      if (workspace?.published && !workspace.published.stale && !gmvEvidence) {
        setError('发布记录与订单、门店汇总无法核对，请重新加载后再导出。')
        return
      }
      const projects = nextProjects.map((project): ProjectView => {
        if (project !== gmv || !workspace) return project
        // 用户可能在请求期间重算日报，后返回的工作区详情优先于项目列表。
        const workspaceStep = gmvEvidence ? gmvEvidence.late ? 'done' : 'late' : nextStep(workspace)
        return { ...project, workspaceStep }
      })
      const evidence = new Map<string, LabEvidence>()
      for (const { path, detail } of details) {
        for (const lab of detail.modules.flatMap((module) => module.labs).filter((item) => item.passed)) {
          evidence.set(lab.code, { pathTitle: path.title, code: lab.code, title: lab.title, level: lab.level, score: lab.bestScore ?? 0 })
        }
      }
      setSnapshot({
        progress: nextProgress, projects, labEvidence: [...evidence.values()],
        gmvRevision: workspace?.revision, gmvEvidence, expired: workspace?.published?.stale
      })
    })().catch(() => {
      if (!page.signal.aborted) setError('求职证据加载失败。重新加载完整证据后可导出。')
    }).finally(() => {
      if (!page.signal.aborted) setLoading(false)
    })
    return () => page.abort()
  }, [revision])

  const progress = snapshot?.progress
  const labEvidence = snapshot?.labEvidence ?? []
  const gmv = snapshot?.projects.find((project) => project.code === 'proj-gmv')
  const report = snapshot?.gmvEvidence
  const activeProjects = (snapshot?.projects ?? []).filter((project) => project.passedLabs > 0 || project.workspaceStep)
  const withExercises = activeProjects.filter((project) => project.labCount > 0)
  const completedProjects = withExercises.filter((project) => project.passedLabs >= project.labCount).length

  async function verifyReport() {
    const page = request.current
    if (!page || page.signal.aborted || snapshot?.gmvRevision === undefined) return false
    setChecking(true)
    try {
      const latest = await readGmvWorkspace(page.signal)
      if (page.signal.aborted) return false
      if (latest.revision !== snapshot.gmvRevision || (report && buildGmvEvidence(latest)?.at !== report.at)) {
        setError('工作区的日报已变化。请重新加载并确认最新版本后再导出。')
        return false
      }
      return true
    } catch {
      if (!page.signal.aborted) setError('暂时无法核对工作区的发布记录，请重新加载后再导出。')
      return false
    } finally {
      if (!page.signal.aborted) setChecking(false)
    }
  }

  const exportMarkdown = async () => {
    if (!progress || loading || error || checking) return
    if (snapshot?.gmvRevision !== undefined && !await verifyReport()) return
    const markdown = buildPortfolioMarkdown({
      progress, projects: activeProjects, labEvidence, gmvEvidence: report, username, evidenceOrigin: window.location.origin
    })
    void trackLearningEvent('portfolio_exported', {
      payload: JSON.stringify({ labs: labEvidence.length, credentials: progress.credentials.length })
    })
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `aetheris-portfolio-${new Date().toISOString().slice(0, 10)}.md`
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const skillColumns: TableColumnsType<ProgressView['skills'][number]> = [
    { title: '能力', dataIndex: 'title' },
    { title: '等级', dataIndex: 'level', width: 80 },
    {
      title: '通过任务',
      key: 'labs',
      width: 110,
      render: (_, row) => `${row.passedLabs}/${row.labs}`
    },
    {
      title: '最佳得分',
      dataIndex: 'bestScore',
      width: 100,
      render: (value: number) => <Typography.Text strong style={{ fontSize: 'var(--font-body)' }}>{value}</Typography.Text>
    }
  ]

  const labColumns: TableColumnsType<LabEvidence> = [
    { title: '路径', dataIndex: 'pathTitle' },
    { title: '任务', dataIndex: 'title', render: (title: string, lab) => <Link to={`/learning/labs/${lab.code}`}>{title}</Link> },
    { title: '等级', dataIndex: 'level', width: 80 },
    { title: '最佳得分', dataIndex: 'score', width: 100 }
  ]

  const projectColumns: TableColumnsType<ProjectView> = [
    { title: '项目', dataIndex: 'title', render: (title: string, project) => <Link to={`/learning/projects/${project.code}`}>{projectBriefs[project.code]?.title ?? title}</Link> },
    { title: '等级', dataIndex: 'level', width: 80 },
    {
      title: '任务进度',
      key: 'progress',
      width: 110,
      render: (_, row) => row.labCount ? `${row.passedLabs}/${row.labCount}` : '—'
    },
    {
      title: '项目交付要求',
      dataIndex: 'deliverables',
      render: (deliverables: string[]) => deliverables.length
        ? <Space wrap size={4}>{deliverables.map((item) => <Tag key={item}>{item}</Tag>)}</Space>
        : '—'
    }
  ]

  const credentialColumns: TableColumnsType<ProgressView['credentials'][number]> = [
    { title: '凭证', dataIndex: 'title' },
    { title: '类型', dataIndex: 'type', width: 140 },
    {
      title: '发放时间',
      dataIndex: 'issuedAt',
      width: 170,
      render: (value: string) => new Date(value).toLocaleString('zh-CN', { hour12: false })
    }
  ]

  return (
    <>
      <PageHeader
        title="求职作品"
        description="用已发布的模拟项目练习面试、整理简历。练习成绩和项目交付分开记录。"
        extra={(
          <Space wrap size={8}>
            <Button icon={<ReloadOutlined />} loading={loading} disabled={checking} onClick={refresh}>刷新</Button>
            <Button type="primary" icon={<DownloadOutlined />} disabled={!progress || loading || checking || !!error} onClick={() => void exportMarkdown()}>导出证据包</Button>
          </Space>
        )}
      />

      {error ? (
        <ErrorState description={error} onRetry={refresh} />
      ) : loading || !progress ? (
        <LoadingState rows={4} />
      ) : (
        <>
          {gmv && (
            <DataSurface className="portfolio-project" title="成交日报 · 数据开发模拟项目" label="成交日报项目成果"
              description={report
                ? `业务日 ${report.dt} · ${report.late ? '更正版' : '首版'}于 ${formatDateTime(report.at)} 模拟发布`
                : snapshot?.expired ? '上游数据已变动，旧版已过期。重新发布后再整理简历。'
                  : '在工作区完成清洗、汇总并发布日报，就可以在这里整理项目经历。'}
              extra={<Link to={projectPath}>查看项目和交接单</Link>}>
              {report ? (
                <>
                  <div className="portfolio-report">
                    <p><strong>{report.amount} 元</strong>　{report.storeCount} 家门店 · {report.orderCount} 笔有效订单</p>
                    {report.firstBatch[0] && <p>首批对账　{report.firstBatch[0]}</p>}
                    {report.correction[0] && <p>次日补数　{report.correction[0]}</p>}
                  </div>
                  <div className="portfolio-next">
                    <Link to="/learning/interview?project=proj-gmv">练习项目面试</Link>
                    <Link to={gmvWorkspacePath}>{report.late ? '查看工作区记录' : '继续处理次日更正'}</Link>
                  </div>
                  <GmvResume evidence={report} verify={verifyReport} />
                </>
              ) : (
                <div className="portfolio-next">
                  <strong>{projectStepLabel(gmv.workspaceStep)}</strong>
                  <Link to={gmv.workspaceStep ? gmvWorkspacePath : projectPath}>{gmv.workspaceStep ? '继续实训' : '开始实训'}</Link>
                </div>
              )}
            </DataSurface>
          )}
          <Row gutter={12} className="stat-row">
            <Col xs={12} lg={6}><StatCard title="完成进度" value={`${progress.completed}/${progress.total}`} icon={<CheckCircleOutlined />} /></Col>
            <Col xs={12} lg={6}><StatCard title="通过任务均分" value={`${progress.averageScore} 分`} icon={<TrophyOutlined />} tone="green" /></Col>
            <Col xs={12} lg={6}><StatCard title="已获凭证" value={`${progress.credentials.length} 项`} icon={<SafetyCertificateOutlined />} tone="orange" /></Col>
            <Col xs={12} lg={6}><StatCard title="练习全通过的项目" value={withExercises.length ? `${completedProjects}/${withExercises.length}` : '—'} icon={<ProjectOutlined />} /></Col>
          </Row>

          <DataSurface title="能力清单" description="由真实提交与判分累计，按能力维度汇总最佳成绩。" label="能力清单">
            <Table
              rowKey="code"
              size="small"
              columns={skillColumns}
              dataSource={progress.skills.filter((skill) => skill.passedLabs > 0)}
              scroll={{ x: 440 }}
              pagination={{ pageSize: 8, hideOnSinglePage: true }}
              locale={{ emptyText: '完成第一个任务后生成能力画像。' }}
            />
          </DataSurface>

          <DataSurface title="已完成任务" description="通过真实判分的任务与最佳得分，可作为技能证据。" label="已完成任务">
            <Table
              rowKey="code"
              size="small"
              columns={labColumns}
              dataSource={labEvidence}
              scroll={{ x: 540 }}
              pagination={{ pageSize: 8, hideOnSinglePage: true }}
              locale={{ emptyText: '暂无已完成任务。' }}
            />
          </DataSurface>

          <DataSurface title="项目练习记录" description="点击项目查看任务判分和项目交付要求。" label="项目练习记录">
            <Table
              rowKey="code"
              size="small"
              columns={projectColumns}
              dataSource={activeProjects}
              scroll={{ x: 570 }}
              pagination={false}
              locale={{ emptyText: '还没有已参与的项目。' }}
            />
          </DataSurface>

          <DataSurface title="凭证" description="完成整条路径后发放，可作为学习证据。" label="凭证">
            <Table
              rowKey="id"
              size="small"
              columns={credentialColumns}
              dataSource={progress.credentials}
              scroll={{ x: 460 }}
              pagination={false}
              locale={{ emptyText: '暂无凭证。' }}
            />
          </DataSurface>
        </>
      )}
    </>
  )
}
