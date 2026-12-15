import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { usePageNavigate } from '@/hooks/usePageNavigate'
import {
  Alert, App, Button, Col, Collapse, Descriptions, Divider, Drawer, Empty, Input, List, Row, Skeleton, Space,
  Steps, Table, Tag, Typography
} from 'antd'
import {
  ArrowLeftOutlined, BulbOutlined, CheckCircleFilled, CloseCircleFilled, PlayCircleOutlined,
  ReloadOutlined, RobotOutlined, SendOutlined
} from '@ant-design/icons'
import PageHeader from '@/components/PageHeader'
import DataSurface from '@/components/DataSurface'
import StatusBadge from '@/components/StatusBadge'
import {
  chatWithTutor, getLab, getSubmission, getTutorHistory, listSubmissions, requestHint, resetLab, startLab, submitLab,
  type HintView, type LabDetail, type SubmissionView, type TutorMessage
} from '@/api/learning'
import { formatDateTime } from '@/utils/format'
import { ErrorState } from '@/components/FeedbackState'
import { courseLessons, coursePath } from './courseMap'
import { difficultyLabel, roleGuides } from './roleGuide'
import { projectExercises } from './projectBriefs'
import { taskBriefs } from './taskBriefs'
import WorkspaceTools from './WorkspaceTools'

function labLoadError(error: unknown): string {
  const response = (error as { response?: { status?: number; data?: { message?: string } } })?.response
  const status = response?.status
  const message = response?.data?.message ?? ''
  if (status === 404 || message.includes('不存在')) return '任务不存在或已下线，请返回学习路径重新选择。'
  if (status === 403) return '没有访问此任务的权限（403），请检查当前账号。'
  if (status === 503) return '学习服务暂时不可用（503），请稍后重试。'
  return '任务加载失败，请稍后重试。'
}

function SubmissionReview({ item }: { item: SubmissionView }) {
  const [detail, setDetail] = useState<SubmissionView>()
  const [pending, setPending] = useState(false)
  const [open, setOpen] = useState(false)
  const { message } = App.useApp()

  async function review() {
    setPending(true)
    try {
      const record = detail ?? await getSubmission(item.id)
      setDetail(record)
      setOpen(true)
    } catch {
      message.error('暂时无法读取这次提交，请重试。')
    } finally {
      setPending(false)
    }
  }

  return (
    <>
      <Button type="link" size="small" loading={pending} onClick={review}>查看记录</Button>
      <Drawer title={`第 ${item.attempt} 次提交`} open={open} onClose={() => setOpen(false)}>
        <Typography.Paragraph>{detail?.result?.summary}</Typography.Paragraph>
        <strong>提交的 SQL</strong>
        <pre className="learn-review-text">{detail?.sql}</pre>
        <strong>我的核对说明</strong>
        <p className="learn-review-text">{detail?.notes || '这次没有填写说明。'}</p>
      </Drawer>
    </>
  )
}

export default function LearningLabPage() {
  const { code = '' } = useParams()
  const navigate = usePageNavigate()
  const [searchParams] = useSearchParams()
  const lessonId = searchParams.get('lesson')
  const relatedLessons = courseLessons.filter((item) => item.practice.some((exercise) => exercise.code === code))
  const lesson = relatedLessons.find((item) => item.id === lessonId)
  const reviewLesson = lesson ?? relatedLessons[0]
  const { message, modal } = App.useApp()
  const [lab, setLab] = useState<LabDetail | null>(null)
  const projectCode = searchParams.get('project')
  const elective = roleGuides[searchParams.get('elective') ?? '']?.electives?.some(([id]) => id === code)
  const fromProject = lab?.code === code && projectCode !== null && lab.projectCode === projectCode
  const projectLesson = fromProject && courseLessons.find((item) =>
    item.id === lessonId && item.project?.code === projectCode
  )
  const backPath = fromProject
    ? `/learning/projects/${projectCode}${projectLesson ? `?lesson=${projectLesson.id}` : ''}`
    : lesson ? `${coursePath}/${lesson.id}` : '/learning'
  const backLabel = fromProject ? '返回实战项目' : lesson ? '返回课程章节' : '返回岗位实训'
  const [sql, setSql] = useState('')
  const [notes, setNotes] = useState('')
  const [result, setResult] = useState<SubmissionView | null>(null)
  const [hint, setHint] = useState<HintView | null>(null)
  const [submissions, setSubmissions] = useState<SubmissionView[]>([])
  const [historyState, setHistoryState] = useState<'loading' | 'ready' | 'error'>('loading')
  const historyRequest = useRef(0)
  const [tutorOpen, setTutorOpen] = useState(false)
  const [tutorMessages, setTutorMessages] = useState<TutorMessage[]>([])
  const [tutorInput, setTutorInput] = useState('')
  const [tutorLoading, setTutorLoading] = useState(false)
  const [tutorModel, setTutorModel] = useState('')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string>()
  const [starting, setStarting] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  const refreshHistory = useCallback(() => {
    const request = ++historyRequest.current
    setHistoryState('loading')
    listSubmissions(code).then((history) => {
      if (request !== historyRequest.current) return
      setSubmissions(history)
      setHistoryState('ready')
    }).catch(() => {
      if (request === historyRequest.current) setHistoryState('error')
    })
  }, [code])

  const refresh = useCallback(async () => {
    setLoading(true)
    refreshHistory()
    try {
      const detail = await getLab(code)
      setLoadError(undefined)
      setLab(detail)
      setSql((current) => (current.trim().length > 0 ? current : detail.starterSql ?? ''))
    } catch (error) {
      setLoadError(labLoadError(error))
    } finally {
      setLoading(false)
    }
  }, [code, refreshHistory])

  useEffect(() => {
    refresh().catch(() => setLoadError('任务加载失败，请稍后重试。'))
  }, [refresh])

  const handleStart = async () => {
    setStarting(true)
    try {
      const sandbox = await startLab(code)
      setLab((current) => (current ? { ...current, sandboxSchema: sandbox.schemaName, sandboxActive: true } : current))
      message.success(`沙箱已就绪：${sandbox.schemaName}（${sandbox.tier === 'medium' ? 'Medium 档' : 'Light 档'}）`)
    } catch {
      message.error('沙箱创建失败，请稍后重试')
    } finally {
      setStarting(false)
    }
  }

  const handleReset = () => {
    modal.confirm({
      title: '重置实验沙箱',
      content: '会删除当前沙箱中的所有改动，并从教学数据集重新复制表。提交记录不会丢失。',
      okText: '确认重置',
      cancelText: '取消',
      onOk: async () => {
        try {
          const sandbox = await resetLab(code)
          setResult(null)
          setHint(null)
          setLab((current) => (current ? { ...current, sandboxSchema: sandbox.schemaName, sandboxActive: true } : current))
          message.success('沙箱已重置')
        } catch {
          message.error('重置失败')
        }
      }
    })
  }

  const handleSubmit = async () => {
    if (!sql.trim()) {
      message.warning('请先编写 SQL')
      return
    }
    setSubmitting(true)
    try {
      const submission = notes.trim() ? await submitLab(code, sql, notes.trim()) : await submitLab(code, sql)
      setResult(submission)
      if (submission.passed) message.success(`任务通过，得分 ${submission.score}`)
      else message.warning(`本次得分 ${submission.score}，请查看反馈`)
      await refresh()
    } catch {
      message.error('提交失败，请检查 SQL 或稍后重试')
    } finally {
      setSubmitting(false)
    }
  }

  const handleHint = async () => {
    try {
      const next = await requestHint(code)
      setHint(next)
    } catch {
      message.error('提示获取失败')
    }
  }

  const openTutor = async () => {
    setTutorOpen(true)
    try {
      setTutorMessages(await getTutorHistory(code))
    } catch {
      // 历史为空不影响新对话
    }
  }

  const sendTutor = async () => {
    const content = tutorInput.trim()
    if (!content) return
    setTutorLoading(true)
    try {
      const chat = await chatWithTutor(code, content)
      setTutorMessages(chat.history)
      setTutorModel(chat.fallback ? '规则导师（未配置大模型）' : chat.model)
      setTutorInput('')
    } catch {
      message.error('AI 导师暂时不可用')
    } finally {
      setTutorLoading(false)
    }
  }

  const sampleColumns = useMemo(() => {
    const columns = result?.result?.sampleColumns ?? []
    return columns.map((column, index) => ({
      title: column,
      dataIndex: String(index),
      key: String(index),
      ellipsis: true
    }))
  }, [result])

  const sampleData = useMemo(() => {
    const rows = result?.result?.sampleRows ?? []
    return rows.map((row, index) => {
      const record: Record<string, string> = { key: String(index) }
      row.forEach((cell, cellIndex) => { record[String(cellIndex)] = cell ?? 'NULL' })
      return record
    })
  }, [result])

  if (loading && !lab) {
    return <Skeleton active paragraph={{ rows: 12 }} />
  }
  if (loadError && !lab) {
    return <ErrorState title="任务加载失败" description={loadError} onRetry={() => void refresh()} />
  }
  if (!lab) {
    return <Empty description="任务不存在或尚未发布" />
  }

  const brief = taskBriefs[lab.code]
  const projectExercise = projectExercises[lab.code]
  const check = brief?.check ?? projectExercise?.check
  return (
    <>
      <PageHeader
        title={projectExercise?.title ?? lab.title}
        description={lab.scenario ? lab.summary : brief?.request ?? lab.summary}
        extra={
          <Space>
            <Button icon={<ArrowLeftOutlined />} onClick={() => navigate(backPath)}>{backLabel}</Button>
            <Button icon={<ReloadOutlined />} onClick={() => void refresh()}>刷新</Button>
          </Space>
        }
        meta={
          <Space wrap>
            <Tag>{lab.level}</Tag>
            <Tag>{difficultyLabel(lab.difficulty)}</Tag>
            {elective && <Tag>跨岗位选练</Tag>}
            {lab.taskType === 'SQL_WRITE' && <Tag color="orange">写任务</Tag>}
            <Tag>{lab.estimatedMinutes} 分钟</Tag>
            <Tag>通过线 {lab.passScore}</Tag>
            {lab.labPosition ? <Tag color="blue">第 {lab.labPosition} / {lab.labTotal} 题</Tag> : null}
            {lab.sandboxActive
              ? <StatusBadge tone="success" dot={false}>沙箱 {lab.sandboxSchema}</StatusBadge>
              : <StatusBadge tone="warning" dot={false}>沙箱未创建</StatusBadge>}
            {lab.level === 'L6' && <Tag>Medium 沙箱（并发受限）</Tag>}
          </Space>
        }
      />

      {/* align="top"：DataSurface 自带 height:100%，两栏并排时不限制会被拉成等高。 */}
      <Row gutter={[16, 16]} align="top">
        <Col xs={24} lg={10}>
          <DataSurface title="题目要求" label="题目要求">
            {lab.scenario && <Typography.Paragraph type="secondary">{lab.scenario}</Typography.Paragraph>}
            {lab.objective && <Typography.Paragraph className="learn-lab-requirements">{lab.objective}</Typography.Paragraph>}
            {check && <p className="learn-check"><strong>动手核对</strong>{check}</p>}
            {lab.steps.length > 0 && (
              <Collapse
                size="small"
                items={[{
                  key: 'steps',
                  label: '解题提示',
                  children: <Steps
                    direction="vertical"
                    size="small"
                    items={lab.steps.map((step) => ({ title: step.title, description: step.detail }))}
                  />
                }]}
              />
            )}
            <Divider style={{ margin: '12px 0' }} />
            {Boolean(lab.knowledge?.length) && (
              <>
                <Typography.Paragraph style={{ marginBottom: 8 }}><strong>知识点</strong></Typography.Paragraph>
                <ul className="learn-knowledge">
                  {lab.knowledge?.map((item) => (
                    <li key={item.title}>
                      <strong>{item.title}</strong>
                      <span>{item.detail}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {relatedLessons.length > 0 && (
              <>
                <Typography.Paragraph><strong>教材讲解</strong></Typography.Paragraph>
                <ul className="learn-knowledge">
                  {relatedLessons.map((item) => (
                    <li key={item.id}><Link to={`${coursePath}/${item.id}`}>{item.title}</Link></li>
                  ))}
                </ul>
              </>
            )}
            <Divider style={{ margin: '12px 0' }} />
            <Descriptions size="small" column={1}>
              <Descriptions.Item label="数据表">
                {lab.tableRefs.map((table) => <Tag key={table}>{table}</Tag>)}
              </Descriptions.Item>
              {lab.datasets?.length ? (
                <Descriptions.Item label="样例数据">
                  <Space size={4} wrap>
                    {lab.datasets.map((dataset) => (
                      <Tag key={`${dataset.code}@${dataset.version}`}>
                        {dataset.code}@{dataset.version} · {dataset.license} · {dataset.rowCount} 行
                        {dataset.piiReviewed ? ' · 已复核 PII' : ''}
                      </Tag>
                    ))}
                  </Space>
                </Descriptions.Item>
              ) : lab.datasetRefs?.length ? (
                <Descriptions.Item label="样例数据">
                  {lab.datasetRefs.map((ref) => <Tag key={ref}>{ref}</Tag>)}
                </Descriptions.Item>
              ) : null}
              <Descriptions.Item label="评分维度">
                {lab.rubric.map((item) => <Tag key={item.key}>{item.name} {item.weight}%</Tag>)}
              </Descriptions.Item>
              <Descriptions.Item label="课程版本">v{lab.version}</Descriptions.Item>
            </Descriptions>
          </DataSurface>

          {hint && (
            <DataSurface
              title={<Space><BulbOutlined />{hint.title}</Space>}
              label="提示"
              style={{ marginTop: 16 }}
            >
              <Typography.Paragraph style={{ marginBottom: 0 }}>{hint.message}</Typography.Paragraph>
              {hint.lastHint && <Typography.Text type="secondary">这是最后一条提示。</Typography.Text>}
            </DataSurface>
          )}
        </Col>

        <Col xs={24} lg={14}>
          <DataSurface
            title="SQL 工作区"
            extra={<span className="learn-panel-note">{lab.taskType === 'SQL_WRITE' ? '写沙箱 · 单条语句' : '只读沙箱 · 单条语句'}</span>}
            label="SQL 工作区"
          >
            <Alert
              type={lab.taskType === 'SQL_WRITE' ? 'warning' : 'info'}
              showIcon
              style={{ marginBottom: 12 }}
              message={lab.taskType === 'SQL_WRITE'
                ? '写任务：只允许单条 INSERT / UPDATE / DELETE，直接写表名。判分后会恢复表里的原始练习数据。'
                : '提交一条查询，直接写题目给出的表名。系统会运行查询并检查结果。'}
            />
            <Input.TextArea
              aria-label="练习 SQL"
              value={sql}
              onChange={(event) => setSql(event.target.value)}
              rows={14}
              spellCheck={false}
              style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--font-body)' }}
              placeholder="-- 从 SELECT 开始，逐步加入过滤、去重或聚合"
            />
            <details className="learn-notes">
              <summary>写下核对说明（选填）</summary>
              <Input.TextArea
                aria-label="我的核对说明"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                maxLength={2000}
                rows={3}
                placeholder="你核对了哪条记录？结果为什么可信？请勿填写真实个人信息。"
              />
              <span className="learn-tool-help">随本次 SQL 一起保存，可在提交记录中查看，不计分。</span>
            </details>
            <Space style={{ marginTop: 12 }} wrap>
              {!lab.sandboxActive && (
                <Button type="primary" icon={<PlayCircleOutlined />} loading={starting} onClick={() => void handleStart()}>
                  开始练习
                </Button>
              )}
              <Button type="primary" icon={<SendOutlined />} loading={submitting} disabled={!sql.trim()} onClick={() => void handleSubmit()}>
                提交判分
              </Button>
              <Button icon={<BulbOutlined />} onClick={() => void handleHint()}>获取提示</Button>
              <Button icon={<RobotOutlined />} onClick={() => void openTutor()}>AI 导师</Button>
              <Button danger icon={<ReloadOutlined />} onClick={handleReset}>重置沙箱</Button>
              {lab.bestScore != null && <Typography.Text type="secondary">历史最高 {lab.bestScore} 分</Typography.Text>}
            </Space>
          </DataSurface>

          <WorkspaceTools code={lab.code} />

          {result?.result && (
            <DataSurface title="判分结果" label="判分结果" style={{ marginTop: 16 }}>
              <Space direction="vertical" style={{ width: '100%' }} size={12}>
                <Alert
                  type={result.result.passed ? 'success' : 'warning'}
                  showIcon
                  message={`得分 ${result.result.score} · ${result.result.passed ? '已通过' : '未通过'}`}
                  description={result.result.summary}
                />
                <List
                  size="small"
                  dataSource={result.result.items}
                  renderItem={(item) => (
                    <List.Item>
                      <Space align="start">
                        {item.passed
                          ? <CheckCircleFilled style={{ color: 'var(--success)', marginTop: 3 }} />
                          : <CloseCircleFilled style={{ color: 'var(--danger)', marginTop: 3 }} />}
                        <Space direction="vertical" size={0}>
                          <span>{item.name}（权重 {item.weight}%）</span>
                          <Typography.Text type="secondary">{item.detail}</Typography.Text>
                        </Space>
                      </Space>
                    </List.Item>
                  )}
                />
                {!result.result.passed && reviewLesson && (
                  <Link to={`${coursePath}/${reviewLesson.id}`}>复习教材 · {reviewLesson.title}</Link>
                )}
                {result.result.passed && (
                  <Space wrap>
                    {!lesson && !fromProject && !elective && lab.prevLabCode && (
                      <Button onClick={() => navigate(`/learning/labs/${lab.prevLabCode}`)}>
                        上一题：{lab.prevLabTitle}
                      </Button>
                    )}
                    {!lesson && !fromProject && !elective && lab.nextLabCode ? (
                      <Button type="primary" onClick={() => navigate(`/learning/labs/${lab.nextLabCode}`)}>
                        下一题：{lab.nextLabTitle}
                      </Button>
                    ) : (
                      <Button type="primary" onClick={() => navigate(backPath)}>{backLabel}</Button>
                    )}
                  </Space>
                )}
                {result.result.sampleRows.length > 0 && (
                  <>
                    <Typography.Text strong>你的结果样例</Typography.Text>
                    <Table
                      size="small"
                      columns={sampleColumns}
                      dataSource={sampleData}
                      pagination={false}
                      scroll={{ x: 'max-content' }}
                    />
                  </>
                )}
                {result.result.hints.length > 0 && (
                  <Alert type="info" showIcon message="下一步建议" description={
                    <ul style={{ margin: 0, paddingLeft: 18 }}>
                      {result.result.hints.map((item) => <li key={item}>{item}</li>)}
                    </ul>
                  } />
                )}
                {result.gradedAt && (
                  <Typography.Text type="secondary">提交时间：{formatDateTime(result.gradedAt)}</Typography.Text>
                )}
              </Space>
            </DataSurface>
          )}

          <DataSurface title="提交时间线" label="提交时间线" style={{ marginTop: 16 }}>
            {historyState === 'error' && (
              <Alert type="warning" message="提交记录暂时无法读取"
                action={<Button size="small" onClick={refreshHistory}>重试读取记录</Button>} />
            )}
            {historyState === 'loading' && <Typography.Text type="secondary">正在读取提交记录…</Typography.Text>}
            {historyState === 'ready' && submissions.length === 0 && <Typography.Text type="secondary">还没有提交记录。</Typography.Text>}
            {submissions.length > 0 && (
              <List
                size="small"
                rowKey="id"
                dataSource={submissions}
                renderItem={(item) => (
                  <List.Item>
                    <Space>
                      <Tag>第 {item.attempt} 次</Tag>
                      <span className="learn-lab-score">得分 {item.score ?? '—'}</span>
                      <StatusBadge tone={item.passed ? 'success' : 'warning'} dot={false}>
                        {item.passed ? '通过' : item.status}
                      </StatusBadge>
                    </Space>
                    <SubmissionReview item={item} />
                  </List.Item>
                )}
              />
            )}
          </DataSurface>
        </Col>
      </Row>

      <Drawer
        title={<Space><RobotOutlined />AI 导师</Space>}
        width={460}
        open={tutorOpen}
        onClose={() => setTutorOpen(false)}
        extra={tutorModel ? <Tag>{tutorModel}</Tag> : null}
      >
        <Space direction="vertical" style={{ width: '100%' }} size={12}>
          <Alert type="info" showIcon message="导师只给提示，不直接给可提交答案；对话会被记录用于教学复盘。" />
          <div style={{ maxHeight: 440, overflow: 'auto' }}>
            {tutorMessages.length === 0 ? <Empty description="问一个具体问题，例如“为什么我的结果行数偏多？”" /> : (
              <Space direction="vertical" style={{ width: '100%' }} size={10}>
                {tutorMessages.map((item, index) => (
                  <div key={`${item.role}-${index}`} className={`tutor-bubble is-${item.role}`}>
                    <Typography.Text type="secondary" style={{ fontSize: 'var(--font-table)' }}>
                      {item.role === 'user' ? '我' : item.model || '导师'}
                    </Typography.Text>
                    <div style={{ whiteSpace: 'pre-wrap' }}>{item.content}</div>
                  </div>
                ))}
              </Space>
            )}
          </div>
          <Input.TextArea
            rows={3}
            value={tutorInput}
            onChange={(event) => setTutorInput(event.target.value)}
            placeholder="描述你卡住的地方，或粘贴报错信息"
          />
          <Button type="primary" icon={<SendOutlined />} loading={tutorLoading} onClick={() => void sendTutor()}>
            发送
          </Button>
        </Space>
      </Drawer>
    </>
  )
}
