import { useEffect, useState } from 'react'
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
import { buildPortfolioMarkdown, type LabEvidence } from './portfolioExport'

export default function LearningPortfolioPage() {
  const session = useAuthSession()
  const [snapshot, setSnapshot] = useState<{ progress: ProgressView; projects: ProjectView[]; labEvidence: LabEvidence[] }>()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string>()

  const [revision, setRevision] = useState(0)
  const refresh = () => setRevision((value) => value + 1)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(undefined)
    void (async () => {
      const [nextProgress, nextProjects, paths] = await Promise.all([
        getProgress(), listProjects(), listLearningPaths()
      ])
      if (!active) return
      const details = await Promise.all(paths.map(async (path) => ({
        path,
        detail: await getLearningPath(path.code)
      })))
      if (!active) return
      const evidence = new Map<string, LabEvidence>()
      for (const { path, detail } of details) {
        for (const lab of detail.modules.flatMap((module) => module.labs).filter((item) => item.passed)) {
          evidence.set(lab.code, { pathTitle: path.title, code: lab.code, title: lab.title, level: lab.level, score: lab.bestScore ?? 0 })
        }
      }
      setSnapshot({ progress: nextProgress, projects: nextProjects, labEvidence: [...evidence.values()] })
    })().catch(() => {
      if (active) setError('求职证据加载失败。重新加载完整证据后可导出。')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [revision, session.generation])

  const progress = snapshot?.progress
  const labEvidence = snapshot?.labEvidence ?? []
  const activeProjects = (snapshot?.projects ?? []).filter((project) => project.passedLabs > 0)
  const completedProjects = activeProjects.filter((project) => project.labCount > 0 && project.passedLabs >= project.labCount).length

  const exportMarkdown = () => {
    if (!progress || loading || error) return
    const username = session.status === 'authenticated' ? session.user.username : undefined
    const markdown = buildPortfolioMarkdown({ progress, projects: activeProjects, labEvidence, username, evidenceOrigin: window.location.origin })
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
    { title: '项目', dataIndex: 'title', render: (title: string, project) => <Link to={`/learning/projects/${project.code}`}>{title}</Link> },
    { title: '等级', dataIndex: 'level', width: 80 },
    {
      title: '任务进度',
      key: 'progress',
      width: 110,
      render: (_, row) => `${row.passedLabs}/${row.labCount}`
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
        description="导出已通过的任务、成绩、项目进度与凭证。"
        extra={(
          <Space size={8}>
            <Button icon={<ReloadOutlined />} loading={loading} onClick={refresh}>刷新</Button>
            <Button type="primary" icon={<DownloadOutlined />} disabled={!progress || loading || !!error} onClick={exportMarkdown}>导出证据包</Button>
          </Space>
        )}
      />

      {error ? (
        <ErrorState description={error} onRetry={refresh} />
      ) : loading || !progress ? (
        <LoadingState rows={4} />
      ) : (
        <>
          <Row gutter={12} className="stat-row">
            <Col xs={12} lg={6}><StatCard title="完成进度" value={`${progress.completed}/${progress.total}`} icon={<CheckCircleOutlined />} /></Col>
            <Col xs={12} lg={6}><StatCard title="通过任务均分" value={`${progress.averageScore} 分`} icon={<TrophyOutlined />} tone="green" /></Col>
            <Col xs={12} lg={6}><StatCard title="已获凭证" value={`${progress.credentials.length} 项`} icon={<SafetyCertificateOutlined />} tone="orange" /></Col>
            <Col xs={12} lg={6}><StatCard title="已完成项目" value={`${completedProjects}/${activeProjects.length}`} icon={<ProjectOutlined />} /></Col>
          </Row>

          <DataSurface title="能力清单" description="由真实提交与判分累计，按能力维度汇总最佳成绩。" label="能力清单">
            <Table
              rowKey="code"
              size="small"
              columns={skillColumns}
              dataSource={progress.skills}
              pagination={false}
              locale={{ emptyText: '完成第一个任务后生成能力画像。' }}
            />
          </DataSurface>

          <DataSurface title="已完成任务" description="通过真实判分的任务与最佳得分，可作为技能证据。" label="已完成任务">
            <Table
              rowKey="code"
              size="small"
              columns={labColumns}
              dataSource={labEvidence}
              pagination={false}
              locale={{ emptyText: '暂无已完成任务。' }}
            />
          </DataSurface>

          <DataSurface title="项目完成记录" description="点击项目查看任务判分和项目交付要求。" label="项目完成记录">
            <Table
              rowKey="code"
              size="small"
              columns={projectColumns}
              dataSource={activeProjects}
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
              pagination={false}
              locale={{ emptyText: '暂无凭证。' }}
            />
          </DataSurface>
        </>
      )}
    </>
  )
}
