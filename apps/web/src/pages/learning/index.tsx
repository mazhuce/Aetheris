import { useCallback, useEffect, useMemo, useState } from 'react'
import { App, Button, Col, Empty, Progress, Row, Segmented, Skeleton, Space, Tag, Typography } from 'antd'
import { PlayCircleOutlined, ReloadOutlined, RightOutlined } from '@ant-design/icons'
import { Link } from 'react-router-dom'
import { usePageNavigate } from '@/hooks/usePageNavigate'
import PageHeader from '@/components/PageHeader'
import DataSurface from '@/components/DataSurface'
import StatusBadge from '@/components/StatusBadge'
import {
  getLearningPath,
  listLearningPaths,
  type LearningPathDetail,
  type LearningPathSummary
} from '@/api/learning'
import { difficultyLabel, lessonForLab, roleGuides, stageTitles, suggestedPath } from './roleGuide'
import { taskBriefs } from './taskBriefs'
import { coursePath } from './courseMap'
import { ErrorState } from '@/components/FeedbackState'
import { readActivePath, saveActivePath } from './activePath'

const statusMeta: Record<string, { label: string; tone: 'success' | 'warning' | 'neutral' }> = {
  passed: { label: '已通过', tone: 'success' },
  in_progress: { label: '进行中', tone: 'warning' },
  not_started: { label: '未开始', tone: 'neutral' }
}

export default function LearningCenterPage() {
  const { message } = App.useApp()
  const navigate = usePageNavigate()
  const [paths, setPaths] = useState<LearningPathSummary[]>([])
  const [activePathCode, setActivePathCode] = useState(readActivePath)
  const [labFilter, setLabFilter] = useState<'all' | 'todo' | 'passed'>('all')
  const [detail, setDetail] = useState<LearningPathDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string>()
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState(false)
  const [detailRevision, updateDetails] = useState(0)

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      const list = await listLearningPaths()
      setLoadError(undefined)
      setPaths(list)
      updateDetails((revision) => revision + 1)
      setActivePathCode((current) => suggestedPath(list, current)?.code ?? '')
    } catch {
      setLoadError('学习数据加载失败，请稍后重试。')
      // 固定 key：开发模式下 StrictMode 会把 effect 跑两遍，
      // 不加 key 就会在顶部叠两条一模一样的红条。
      message.error({ content: '学习数据加载失败，请稍后重试', key: 'learning-load-error' })
    } finally {
      setLoading(false)
    }
  }, [message])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const activePath = paths.find((item) => item.code === activePathCode) ?? paths[0]
  const activeCode = activePath?.code ?? ''
  const guide = roleGuides[activeCode]
  const skills = detail?.code === activeCode ? detail.skills : []
  const modules = useMemo(() => detail?.code === activeCode ? detail.modules : [], [detail, activeCode])
  const visibleModules = useMemo(() => {
    if (labFilter === 'all') return modules
    return modules
      .map((module) => ({
        ...module,
        labs: module.labs.filter((lab) => (labFilter === 'passed' ? lab.status === 'passed' : lab.status !== 'passed'))
      }))
      .filter((module) => module.labs.length > 0)
  }, [modules, labFilter])
  const visibleLabCount = visibleModules.reduce((sum, module) => sum + module.labs.length, 0)

  // 路径详情跟随选中的路径；StrictMode 下用固定 key 防重复提示。
  useEffect(() => {
    if (!activeCode) return
    let active = true
    setDetailLoading(true)
    setDetailError(false)
    setDetail(null)
    getLearningPath(activeCode)
      .then((data) => { if (active) setDetail(data) })
      .catch(() => {
        if (active) setDetailError(true)
      })
      .finally(() => { if (active) setDetailLoading(false) })
    return () => { active = false }
  }, [activeCode, detailRevision])

  // 记住岗位路径选择：进入任务再返回时保持同一路径，而不是回落到第一条。
  useEffect(() => {
    if (activeCode) saveActivePath(activeCode)
  }, [activeCode])

  const nextLab = modules.flatMap((module) => module.labs).find((lab) => !lab.passed)

  if (loadError && paths.length === 0) {
    return (
      <ErrorState
        title="学习数据加载失败"
        description={loadError}
        onRetry={() => void refresh()}
      />
    )
  }

  return (
    <>
      <PageHeader
        title="岗位实训"
        description="选一个岗位，按顺序练习，也可以直接挑工作里遇到的问题。"
        extra={(
          <Space size={8} wrap>
            <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void refresh()}>刷新</Button>
            {nextLab && (
              <Button
                type="primary"
                icon={<PlayCircleOutlined />}
                onClick={() => navigate(`/learning/labs/${nextLab.code}`)}
              >
                {activePath?.completedLabs || nextLab.status === 'in_progress' ? '继续实训' : '开始实训'}
              </Button>
            )}
          </Space>
        )}
      />

      {/* 多条学习路径时提供切换；单条路径不占版面。 */}
      {paths.length > 1 && (
        <Segmented
          className="learn-path-switch"
          value={activeCode}
          onChange={(value) => { setActivePathCode(value); setLabFilter('all') }}
          options={paths.map((item) => ({ value: item.code, label: roleGuides[item.code]?.name ?? item.title }))}
        />
      )}

      {/* align="top"：DataSurface 自带 height:100%，左右并排时不加限制会被拉到
          与最高一栏等高，右侧会出现大片空白边框。 */}
      <Row gutter={[16, 16]} align="top">
        <Col xs={24} lg={16}>
          <DataSurface
            title={activePath?.title ?? '学习路径'}
            description={guide?.goal ?? activePath?.description}
            extra={<Link className="learn-course-shortcut" to={coursePath}>课程教材</Link>}
            label="学习路径详情"
          >
            {detailError ? (
              <ErrorState title="路径详情加载失败" description="重新加载后可查看课程模块和任务。" onRetry={() => updateDetails((revision) => revision + 1)} />
            ) : (loading || detailLoading) && !detail ? (
              <Skeleton active />
            ) : !activePath ? (
              <Empty description="还没有已发布的学习路径" />
            ) : (
              <>
                <div className="learn-meta">
                  <div className="learn-meta-item">
                    <span>本岗位已通过</span>
                    <strong>{activePath.completedLabs} / {activePath.labCount}</strong>
                  </div>
                  <div className="learn-meta-item">
                    <span>预计投入</span>
                    <strong>{activePath.estimatedHours} 小时</strong>
                  </div>
                  <div className="learn-meta-progress">
                    <span>实训进度</span>
                    <Progress percent={activePath.progressPercent} showInfo={false} size="small" />
                    <strong>{activePath.progressPercent}%</strong>
                  </div>
                </div>

                <Space style={{ marginTop: 12 }} size={8} wrap>
                  <Segmented
                    size="small"
                    value={labFilter}
                    onChange={(value) => setLabFilter(value as 'all' | 'todo' | 'passed')}
                    options={[
                      { value: 'all', label: '全部' },
                      { value: 'todo', label: '未完成' },
                      { value: 'passed', label: '已通过' }
                    ]}
                  />
                  <Typography.Text type="secondary">共 {visibleLabCount} 个任务</Typography.Text>
                </Space>

                <div className="learn-modules">
                  {visibleModules.length === 0 ? (
                    <Empty description={modules.length ? '没有符合筛选的任务' : '当前岗位还没有练习'} />
                  ) : visibleModules.map((module) => {
                    const title = stageTitles[module.code] ?? module.title
                    const stage = modules.findIndex((item) => item.code === module.code) + 1
                    const lesson = module.labs.length ? lessonForLab(module.labs[0].code) : undefined
                    return (
                      <section className="learn-module" key={module.code} aria-label={title}>
                        <header className="learn-module-head">
                          <h3>{stage}. {title}</h3>
                          <span className="learn-module-count">{module.labs.length} 个任务</span>
                          {lesson && <Link className="learn-stage-lesson" to={`${coursePath}/${lesson.id}`}>读教材 · {lesson.title}</Link>}
                        </header>
                        {!stageTitles[module.code] && module.objective && <p className="learn-module-objective">{module.objective}</p>}
                        <div className="learn-lab-list">
                          {module.labs.map((lab) => {
                            const meta = statusMeta[lab.status] ?? statusMeta.not_started
                            const request = taskBriefs[lab.code]?.request ?? lab.summary
                            return (
                              <button
                                key={lab.code}
                                type="button"
                                className="learn-lab"
                                onClick={() => navigate(`/learning/labs/${lab.code}`)}
                              >
                                <span className="learn-lab-main">
                                  <span className="learn-lab-title">
                                    <strong>{lab.title}</strong>
                                    <Tag>{difficultyLabel(lab.difficulty)}</Tag>
                                  </span>
                                  {request && <span className="learn-lab-summary">{request}</span>}
                                </span>
                                <span className="learn-lab-meta">
                                  <span>{lab.estimatedMinutes} 分钟</span>
                                  {lab.bestScore != null && (
                                    <span className="learn-lab-score">{lab.bestScore} 分</span>
                                  )}
                                  <StatusBadge tone={meta.tone} dot={false}>{meta.label}</StatusBadge>
                                  <RightOutlined className="learn-lab-arrow" />
                                </span>
                              </button>
                            )
                          })}
                        </div>
                      </section>
                    )
                  })}
                </div>
              </>
            )}
          </DataSurface>
        </Col>

        <Col xs={24} lg={8}>
          <div className="learn-role-sidebar">
            {guide && <DataSurface title="工作中还会遇到" label="跨岗位选练">
              <p className="learn-empty-copy">按需选练，不会切换你的岗位。</p>
              <ul className="learn-electives">
                {guide.electives.map(([code, label]) => (
                  <li key={code}>
                    <Link to={`/learning/labs/${code}?elective=${activeCode}`}>{label}</Link>
                  </li>
                ))}
              </ul>
              <Link to="/learning/projects">查看相关实战项目 <RightOutlined /></Link>
            </DataSurface>}
            <DataSurface title="本岗位技能" label="本岗位技能" extra={<Link to="/learning/portfolio">成绩与凭证</Link>}>
              {detailLoading ? <Skeleton active paragraph={{ rows: 2 }} /> : detailError ? <p>暂时无法查看技能进度</p> : skills.length === 0 ? (
                <Empty description="完成第一个任务后生成能力画像" />
              ) : (
                <ul className="learn-skills">
                  {skills.map((skill) => {
                    const percent = skill.labs === 0 ? 0 : Math.round((skill.passedLabs / skill.labs) * 100)
                    return (
                      <li className="learn-skill" key={skill.code}>
                        <div className="learn-skill-head">
                          <strong>{skill.title}</strong>
                          <span className="learn-skill-score">{skill.bestScore} 分</span>
                        </div>
                        <Progress percent={percent} showInfo={false} size="small" />
                        <span className="learn-skill-meta">{skill.passedLabs}/{skill.labs} 个任务通过</span>
                      </li>
                    )
                  })}
                </ul>
              )}
            </DataSurface>
          </div>
        </Col>
      </Row>
    </>
  )
}
