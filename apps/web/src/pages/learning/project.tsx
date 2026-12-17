import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { usePageNavigate } from '@/hooks/usePageNavigate'
import { Button, Col, List, Progress, Row, Skeleton, Space, Tag, Typography } from 'antd'
import { ArrowLeftOutlined, ExperimentOutlined, RightOutlined } from '@ant-design/icons'
import PageHeader from '@/components/PageHeader'
import DataSurface from '@/components/DataSurface'
import StatusBadge from '@/components/StatusBadge'
import { ErrorState } from '@/components/FeedbackState'
import { getProject, type ProjectDetail } from '@/api/learning'
import { useAuthSession } from '@/hooks/useAuthSession'
import { courseLessons, coursePath } from './courseMap'
import ProjectHandover from './ProjectHandover'
import { gmvWorkspacePath } from '@/constants/navigation'
import { deliveryLine, stages, workspaceStatus } from '@/pages/development/sql/gmvFlow'
import { useGmvWorkspace } from '@/pages/development/sql/useGmvWorkspace'
import '@/pages/development/sql/gmv.css'
import { taskBriefs } from './taskBriefs'
import { exerciseProgress, projectBriefs, projectExercises, projectLabs } from './projectBriefs'

const statusMeta: Record<string, { text: string; tone: 'success' | 'warning' | 'neutral' }> = {
  passed: { text: '已通过', tone: 'success' },
  in_progress: { text: '进行中', tone: 'warning' },
  not_started: { text: '未开始', tone: 'neutral' }
}

export default function LearningProjectPage() {
  const { code = '' } = useParams()
  const session = useAuthSession()
  return <ProjectPage key={`${session.generation}:${code}`} code={code} userId={session.user?.id} />
}

function ProjectPage({ code, userId }: { code: string; userId?: number }) {
  const navigate = usePageNavigate()
  const [searchParams] = useSearchParams()
  const linkedLessons = courseLessons.filter((lesson) => lesson.project?.code === code)
  const fromLesson = linkedLessons.find((lesson) => lesson.id === searchParams.get('lesson'))
  const [project, setProject] = useState<ProjectDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [missing, setMissing] = useState(false)
  const [revision, retry] = useState(0)
  const gmv = useGmvWorkspace(project?.code === 'proj-gmv')

  useEffect(() => {
    let active = true
    setProject(null)
    setMissing(false)
    setLoading(true)
    getProject(code)
      .then((data) => { if (active) setProject(data) })
      .catch((error: { response?: { status?: number } }) => {
        if (active) setMissing(error?.response?.status === 404)
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [code, revision])

  if (loading) return <Skeleton active paragraph={{ rows: 8 }} />
  if (!project) return <ErrorState title={missing ? '项目不存在或尚未发布' : '项目加载失败'}
    description={missing ? '返回实战项目可查看当前已发布的项目。' : '请重新加载项目详情。'}
    onRetry={missing ? undefined : () => retry((value) => value + 1)} />

  const { labCount, passedLabs, percent } = exerciseProgress(project)
  const brief = projectBriefs[project.code]
  const requirements = (
    <>
      {project.scenario && <Typography.Paragraph>{project.scenario}</Typography.Paragraph>}
      {project.deliverables.length > 0 && (
        <ul className="learn-knowledge">
          {project.deliverables.map((item) => <li key={item}>{item}</li>)}
        </ul>
      )}
    </>
  )

  return (
    <>
      <PageHeader
        title={brief?.title ?? project.title}
        description={brief?.request ?? project.summary}
        extra={<Button icon={<ArrowLeftOutlined />} onClick={() => navigate(
          fromLesson ? `${coursePath}/${fromLesson.id}` : '/learning/projects'
        )}>{fromLesson ? '返回课程章节' : '返回实战项目'}</Button>}
        meta={<Space wrap><Tag>{project.level}</Tag>
          <StatusBadge tone={percent === 100 ? 'success' : 'warning'} dot={false}>
            练习通过 {passedLabs}/{labCount}
          </StatusBadge></Space>}
      />

      {project.code === 'proj-gmv' && (
        <DataSurface title="在数据工作区做日报" label="成交日报实训"
          description="用模拟订单写 SQL。清洗结果交给门店汇总，再从门店汇总生成日报。发布后还有一笔次日才到的更正。">
          <div className="gmv-entry">
            <div>
              {gmv.error ? <span role="alert">{gmv.error} <Button type="link" onClick={() => void gmv.execute()}>刷新进度</Button></span>
                : gmv.state ? (
                  <>
                    <strong>{workspaceStatus(gmv.state)}</strong>
                    <p>已生成 {stages.filter((key) => gmv.state?.stages[key] && !gmv.state.stages[key]?.stale).length}/3 张表
                      {gmv.state.published && ` · 模拟发布 · ${deliveryLine(gmv.state)}`}</p>
                    {gmv.state.published && !gmv.state.published.stale && (
                      <Space wrap size="middle">
                        <Link to="/learning/portfolio">去求职作品整理简历</Link>
                        <Link to="/learning/interview?project=proj-gmv">练习项目面试</Link>
                      </Space>
                    )}
                  </>
                ) : '正在读取工作区进度…'}
            </div>
            <Button type="primary" onClick={() => navigate(gmvWorkspacePath + (fromLesson ? '?lesson=warehouse' : ''))}>
              {gmv.state?.published && !gmv.state.published.stale && gmv.state.late ? '查看日报和执行记录'
                : gmv.state?.revision ? '继续在工作区开发' : '进入数据工作区'}
            </Button>
          </div>
          <div className="gmv-hint">
            <Link to={gmvWorkspacePath + '?scenario=multi-day' + (fromLesson ? '&lesson=warehouse' : '')}>进阶选练 · 多日成交日报</Link>
            <span className="gmv-muted">　处理同一时刻的多个版本和缺失门店，逐日核对更正影响。进度独立保存。</span>
          </div>
        </DataSurface>
      )}
      <Row gutter={[16, 16]} align="top">
        <Col xs={24} lg={8}>
          <DataSurface title="要交什么" label="项目要求" className="project-requirements">
            {brief?.deliverable ? (
              <>
                <Typography.Paragraph>{brief.deliverable}</Typography.Paragraph>
                <Typography.Text strong>交给同事前，自己核对</Typography.Text>
                <ul className="learn-knowledge">
                  {brief.checks.map((item) => <li key={item}>{item}</li>)}
                </ul>
                {project.code === 'proj-gmv' && (
                  <Typography.Paragraph>
                    要查原始金额，可在新标签页做
                    <Link to="/learning/labs/de-l1-01" target="_blank" rel="noopener noreferrer">「查一天的订单金额」</Link>。
                    选练保留当天全部记录。先看行数和金额是否对得上门店合计，再按订单号查差额。
                  </Typography.Paragraph>
                )}
                {(project.scenario || project.deliverables.length > 0) && (
                  <details><summary>查看原项目说明和交付清单</summary>{requirements}</details>
                )}
              </>
            ) : requirements}
            {linkedLessons.length > 0 && (
              <Space direction="vertical">
                <Typography.Text strong>对应教材</Typography.Text>
                {linkedLessons.map((lesson) => (
                  <Link key={lesson.id} to={`${coursePath}/${lesson.id}`}>{lesson.title}</Link>
                ))}
              </Space>
            )}
          </DataSurface>
        </Col>
        <Col xs={24} lg={16}>
          <DataSurface title={project.code === 'proj-gmv' ? '对照练习 · 复现旧报表' : '项目练习'} label="项目题目" className="project-exercises"
            extra={<Progress type="circle" size={36} percent={percent} />}
            description={project.code === 'proj-gmv'
              ? '这里的三道独立练习用于查旧报表，结果不会自动传给下一题。连续开发和模拟发布在上方数据工作区完成。'
              : '做过的题可以直接回看。练习由系统判分，交接单另需人工复核。'}>
            <List
              dataSource={projectLabs(project)}
              renderItem={(lab) => {
                const meta = statusMeta[lab.status] ?? statusMeta.not_started
                const context = new URLSearchParams({ project: project.code })
                if (fromLesson) context.set('lesson', fromLesson.id)
                return (
                  <List.Item>
                    <List.Item.Meta
                      avatar={<ExperimentOutlined />}
                      title={<Space wrap>{projectExercises[lab.code]?.title ?? lab.title}<Tag>{lab.level}</Tag>{lab.bestScore != null && <span className="learn-lab-score">{lab.bestScore} 分</span>}
                        <StatusBadge tone={meta.tone} dot={false}>{meta.text}</StatusBadge></Space>}
                      description={<>{brief?.steps?.[lab.code] ?? taskBriefs[lab.code]?.request ?? projectExercises[lab.code]?.check ?? lab.summary} · 约 {lab.estimatedMinutes} 分钟</>}
                    />
                    <Button type="link" onClick={() => navigate(`/learning/labs/${lab.code}?${context}`)}>
                      {lab.passed ? '回看练习' : '做这道题'} <RightOutlined />
                    </Button>
                  </List.Item>
                )
              }}
            />
          </DataSurface>
          <ProjectHandover project={project} userId={userId} workspace={gmv.state} />
        </Col>
      </Row>
    </>
  )
}
