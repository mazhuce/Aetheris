import { useState } from 'react'
import { App, Button, Progress, Space } from 'antd'
import { CheckCircleOutlined, PlayCircleOutlined, ReadOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { usePageNavigate } from '@/hooks/usePageNavigate'
import { getLearningPath, getProgress, listLearningPaths, listProjects, type LearningPathSummary } from '@/api/learning'
import DataSurface from '@/components/DataSurface'
import { EmptyState, ErrorState, LoadingState } from '@/components/FeedbackState'
import { useAuthSession } from '@/hooks/useAuthSession'
import { readActivePath, saveActivePath } from '@/pages/learning/activePath'
import { courseLessons, coursePath } from '@/pages/learning/courseMap'
import { lessonForLab, relatedProjects, roleGuides, suggestedPath } from '@/pages/learning/roleGuide'
import { taskBriefs } from '@/pages/learning/taskBriefs'
import { projectStepLabel } from '@/pages/development/sql/gmvFlow'
import { projectBriefs } from '@/pages/learning/projectBriefs'
import { useCourseProgress } from '@/pages/learning/courseProgress'

function ReadingProgress({ path }: { path?: string }) {
  const navigate = usePageNavigate()
  const progress = useCourseProgress()
  const guide = path && roleGuides[path]
  const chapters = guide ? guide.chapters.flatMap((id) => courseLessons.filter((item) => item.id === id)) : courseLessons
  const known = progress.data?.lessons.filter((item) => chapters.some(({ id }) => id === item.lessonId))
  const resume = chapters.find((item) => item.id === progress.resume?.id)
  const lesson = resume ?? chapters.find((item) => !known?.some((entry) => entry.lessonId === item.id && entry.read))
    ?? chapters[0] ?? courseLessons[0]
  return (
    <DataSurface title={guide ? `${guide.name}教材` : '课程教材'}
      extra={<Space wrap size="middle"><Link to={coursePath + '/practice'}>按专题练题</Link><Link to={coursePath}>全部教材</Link></Space>}
      label="教材进度">
      {progress.isError ? (
        <ErrorState title="教材进度加载失败" description="仍可从目录打开教材。" onRetry={() => void progress.refetch()} />
      ) : !known ? <LoadingState rows={2} /> : (
        <div className="learning-reading">
          <div>
            <h3>{lesson.title}</h3>
            <div className="learning-reading-counts">
              <span>已读 {known.filter((item) => item.read).length} / {chapters.length} 章</span>
              <span>自测通过 {known.filter((item) => item.selfCheckPassed).length} / {chapters.length} 章</span>
            </div>
          </div>
          <Button icon={<ReadOutlined />} onClick={() => navigate(`${coursePath}/${lesson.id}`)}>
            {resume ? '继续阅读' : '开始阅读'}
          </Button>
        </div>
      )}
    </DataSurface>
  )
}

function Practice({ path, generation }: { path: LearningPathSummary; generation: number }) {
  const navigate = usePageNavigate()
  const detail = useQuery({
    queryKey: ['learning-overview', generation, 'path', path.code],
    queryFn: () => getLearningPath(path.code),
    staleTime: 0,
    gcTime: 0
  })

  if (detail.isPending) return <LoadingState rows={3} />
  if (detail.isError) return (
    <ErrorState title="实训任务加载失败" description="请重试或切换到另一条岗位路径。" onRetry={() => void detail.refetch()} />
  )
  const labs = detail.data.modules.flatMap((item) => item.labs)
  const next = labs.find((lab) => !lab.passed)
  const reading = next && lessonForLab(next.code)
  const open = (url: string) => {
    // 仅在学员实际进入时记住推荐路径，避免浏览首页改写之前的选择。
    saveActivePath(path.code)
    navigate(url)
  }

  return (
    <div className="learning-practice">
      <span className="learning-practice-path">{path.title}</span>
      {next ? (
        <>
          <h3>{next.title}</h3>
          <p>{taskBriefs[next.code]?.request ?? next.summary}</p>
          <span className="learning-practice-time">{next.level} · 预计 {next.estimatedMinutes} 分钟</span>
          <Space wrap>
            <Button type="primary" icon={<PlayCircleOutlined />} onClick={() => open(`/learning/labs/${next.code}`)}>
              {path.completedLabs || next.status === 'in_progress' ? '继续学习' : '开始实训'}
            </Button>
            {reading && <Button onClick={() => open(`${coursePath}/${reading.id}`)}>阅读对应章节</Button>}
          </Space>
        </>
      ) : (
        <>
          <h3>{labs.length ? '这条路径的任务已全部通过' : '这条路径暂无可做的任务'}</h3>
          <p>{labs.length ? '可以用下面的项目练习交付结果，也可以回到岗位实训复习。' : '可以先读教材，或查看实战项目。'}</p>
        </>
      )}
    </div>
  )
}

export default function LearningOverview() {
  const { message } = App.useApp()
  const navigate = usePageNavigate()
  const { generation } = useAuthSession()
  const [selected, setSelected] = useState('')
  const [stored] = useState(readActivePath)
  const key = ['learning-overview', generation]
  // 做题返回后即取最新进度。三个接口独立显示，单项故障不阻塞继续学习。
  const paths = useQuery({ queryKey: [...key, 'paths'], queryFn: listLearningPaths, staleTime: 0, gcTime: 0 })
  const progress = useQuery({ queryKey: [...key, 'progress'], queryFn: getProgress, staleTime: 0, gcTime: 0 })
  const projects = useQuery({ queryKey: [...key, 'projects'], queryFn: listProjects, staleTime: 0, gcTime: 0 })
  const list = paths.data ?? []
  const active = list.find((path) => path.code === selected) ?? suggestedPath(list, stored)
  const recommended = active && relatedProjects(active.code, projects.data ?? [])
  const project = recommended?.find((item) => item.workspaceStep && item.workspaceStep !== 'done')
    ?? recommended?.find((item) => item.code === 'proj-gmv' ? item.workspaceStep !== 'done' : item.passedLabs < item.labCount)
    ?? recommended?.[0]
  const completed = projects.data?.filter((item) => item.labCount > 0 && item.passedLabs >= item.labCount).length
  const metrics = [
    { label: '已完成任务', value: progress.data && `${progress.data.completed}/${progress.data.total}` },
    { label: '通过任务均分', value: progress.data?.averageScore },
    { label: '路径凭证', value: progress.data?.credentials.length },
    { label: '练习全通过的项目', value: projects.data && `${completed}/${projects.data.length}` }
  ]

  return (
    <>
      <div className="learning-overview">
        <div className="learning-overview-main">
          <DataSurface title="当前实训" label="当前实训">
            {paths.isPending ? <LoadingState rows={3} />
              : paths.isError ? <ErrorState title="岗位路径加载失败" description="请重新加载路径和任务。" onRetry={() => void paths.refetch()} />
                : active ? <Practice path={active} generation={generation} />
                  : <EmptyState title="暂无已发布的岗位路径" description="可以先阅读课程教材。" compact />}
          </DataSurface>
          {active && project && (
            <DataSurface title="岗位项目" label="岗位推荐项目" extra={<Link to="/learning/projects">全部项目</Link>}>
              <div className="learning-reading">
                <div>
                  <h3>{projectBriefs[project.code]?.title ?? project.title}</h3>
                  {project.code === 'proj-gmv' && <span>数据工作区 · {projectStepLabel(project.workspaceStep)}</span>}
                  <p className="learning-project-goal">{projectBriefs[project.code]?.request ?? project.summary}</p>
                </div>
                <Button onClick={() => {
                  saveActivePath(active.code)
                  navigate(`/learning/projects/${project.code}`)
                }}>
                  {project.workspaceStep || project.passedLabs ? '继续项目' : '查看项目'}
                </Button>
              </div>
            </DataSurface>
          )}
          <ReadingProgress path={active?.code} />
        </div>
        {active && (
          <DataSurface title="选择岗位" label="选择岗位路径"
            extra={<Link to="/learning" onClick={() => saveActivePath(active.code)}>查看岗位实训</Link>}>
            <div className="learning-path-list">
              {list.map((path) => (
                <button type="button" key={path.code} aria-pressed={path.code === active.code}
                  onClick={() => { setSelected(path.code); saveActivePath(path.code) }}>
                  <span className="learning-path-name">{path.title}</span>
                  <span className="learning-path-count">
                    {path.labCount > 0 && path.completedLabs === path.labCount && <CheckCircleOutlined />}
                    {path.completedLabs} / {path.labCount} 题
                  </span>
                  <Progress percent={path.progressPercent} showInfo={false} size="small" />
                </button>
              ))}
            </div>
            {roleGuides[active.code] && <p className="learning-role-goal">{roleGuides[active.code].goal}</p>}
          </DataSurface>
        )}
      </div>
      <DataSurface title="我的学习" label="全部路径的学习进度">
        <dl className="learning-overview-metrics">
          {metrics.map(({ label, value }) => (
            <div key={label}><dt>{label}</dt><dd>{value ?? '—'}</dd></div>
          ))}
        </dl>
        {(progress.isError || projects.isError) && (
          <div role="alert" className="learning-overview-error">
            部分统计暂时无法加载
            <Button size="small" onClick={() => {
              Promise.all([progress, projects].filter((query) => query.isError)
                .map((query) => query.refetch({ throwOnError: true })))
                .catch(() => { message.error('部分统计仍无法加载，请稍后再试。') })
            }}>重新加载</Button>
          </div>
        )}
      </DataSurface>
    </>
  )
}
