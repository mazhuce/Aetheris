import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { Button, Input, Space } from 'antd'
import { Link } from 'react-router-dom'
import { readGmvWorkspace } from '@/api/gmvWorkspace'
import DataSurface from '@/components/DataSurface'
import { EmptyState, ErrorState, LoadingState } from '@/components/FeedbackState'
import PageHeader from '@/components/PageHeader'
import VirtualTeacher from '@/components/VirtualTeacher'
import { gmvWorkspacePath } from '@/constants/navigation'
import { useAuthSession } from '@/hooks/useAuthSession'
import { formatDateTime } from '@/utils/format'
import { buildGmvEvidence, type GmvEvidence } from './gmvEvidence'
import './gmv-project-interview.css'

type Assessment = 'clear' | 'review'

interface Question {
  id: string
  title: string
  prompt: string
  checks: string[]
  evidence?: string[]
}

function buildQuestions(report: GmvEvidence): Question[] {
  const edition = report.late ? '更正版' : '首版'
  const questions: Question[] = [
    {
      id: 'scope',
      title: '成交额口径',
      prompt: '先介绍一下你交付的日报。它算的是哪一天的成交，哪些订单算进去，最后算出了多少？',
      checks: [
        '交代业务日期。按订单号保留最新一条记录，再排除已删除或数量不为正的订单。',
        '每笔成交额用数量乘单价计算。先按门店汇总，再按天汇总到全平台。'
      ],
      evidence: [`${report.dt} 的${edition}日报覆盖 ${report.storeCount} 家门店，共 ${report.orderCount} 笔订单，成交额 ${report.amount} 元。`]
    },
    {
      id: 'reconciliation',
      title: '首批对账差额',
      prompt: report.firstBatch.length
        ? '旧日报和你做的首版对不上。你是怎么找到差额的？用一笔订单说说两边各算了多少钱。'
        : '如果旧日报和你做的首版对不上，你会从哪里开始查？怎么确认差额是重复计入造成的？',
      checks: [
        '对齐业务日期和首批数据范围，先按门店缩小范围，再按订单号核对各次更新。',
        '旧报表会累加多条符合条件的更新。清洗时先保留最新一条，再判断是否计入。逐笔加总差额，与日报总差额核对。'
      ],
      evidence: report.firstBatch
    },
    {
      id: 'release',
      title: '发布前核对',
      prompt: '运营要拿这份日报用。发布前你怎么验收？发现订单笔数或金额对不上时，你会回到哪里查？',
      checks: [
        '核对订单明细、门店汇总和日报的成交额，以及业务日期是否一致。',
        '用订单明细的行数和门店订单数的合计核对日报笔数。有差异时先定位门店，再查原始订单和过滤条件。'
      ],
      evidence: [`已发布日报记录了 ${report.orderCount} 笔订单，门店汇总覆盖 ${report.storeCount} 家门店。`]
    }
  ]
  if (report.late && report.correction.length) {
    questions.push({
      id: 'correction',
      title: '次日补数重发',
      prompt: '次日才收到一笔订单更正。你重算了哪一天，日报金额变了多少，重发时会怎么和运营交代？',
      checks: [
        '按更正订单的业务日期确认要重算的日期。更新订单明细后，重新汇总门店和当天日报。',
        '核对受影响的订单和金额变化，验证新日报后重新发布。告诉运营业务日期、新旧金额和变化原因。'
      ],
      evidence: report.correction
    })
  }
  return questions
}

type ReportLoad =
  | { status: 'loading' | 'error' }
  | { status: 'empty'; stale: boolean }
  | { status: 'ready'; report: GmvEvidence }

export default function GmvProjectInterview() {
  const session = useAuthSession()
  return (
    <div className="gmv-interview">
      <PageHeader title="成交日报项目面试" description="用自己发布的日报，练习回答数据岗位的项目追问。"
        extra={<Space wrap size={12}>
          <Link to="/learning/portfolio">返回求职作品</Link>
          <Link to="/learning/interview">普通模拟面试</Link>
        </Space>} />
      {session.status === 'authenticated' && <LoadReport key={session.generation} />}
    </div>
  )
}

function LoadReport() {
  const [load, setLoad] = useState<ReportLoad>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const request = new AbortController()
    readGmvWorkspace(request.signal).then((workspace) => {
      if (request.signal.aborted) return
      const report = buildGmvEvidence(workspace)
      setLoad(report ? { status: 'ready', report } : { status: 'empty', stale: !!workspace.published?.stale })
    }).catch(() => {
      if (!request.signal.aborted) setLoad({ status: 'error' })
    })
    return () => request.abort()
  }, [attempt])

  const retry = () => {
    setLoad({ status: 'loading' })
    setAttempt((value) => value + 1)
  }

  if (load.status === 'ready') return <Practice report={load.report} />
  return (
    <DataSurface>
      {load.status === 'loading' && <div role="status" aria-label="正在读取已发布日报"><LoadingState rows={3} /></div>}
      {load.status === 'error' && <ErrorState title="无法读取你的日报" description="请重新加载后开始练习。" onRetry={retry} />}
      {load.status === 'empty' && <EmptyState
        title={load.stale ? '上次发布的日报已失效' : '还没有可用于面试的日报'}
        description={load.stale ? '回到实训，重算并重新发布后即可练习。' : '先在实训中完成发布，再用你的日报练习。'}
        action={<Space wrap>
          <Link to={gmvWorkspacePath}>前往成交日报实训</Link>
          <Button onClick={retry}>重新读取日报</Button>
        </Space>} />}
    </DataSurface>
  )
}

type PracticeStep = { index: number; retrying: boolean } | null

const assessmentLabel = { clear: '能讲清楚', review: '待复练' }

function Practice({ report }: { report: GmvEvidence }) {
  const questions = buildQuestions(report)
  const [step, setStep] = useState<PracticeStep>({ index: 0, retrying: false })
  const [assessments, setAssessments] = useState<Partial<Record<string, Assessment>>>({})
  const needsReview = Object.values(assessments).includes('review')
  const heading = useRef<HTMLHeadingElement>(null)
  const hasInteracted = useRef(false)

  useLayoutEffect(() => {
    if (hasInteracted.current) heading.current?.focus()
  }, [step])

  const rate = (assessment: Assessment) => {
    if (!step) return
    hasInteracted.current = true
    const question = questions[step.index]
    setAssessments((previous) => ({ ...previous, [question.id]: assessment }))
    setStep(step.retrying || step.index === questions.length - 1 ? null : { index: step.index + 1, retrying: false })
  }

  return (
    <div className="gmv-interview-grid">
      <DataSurface label="项目口述练习">
        {step ? <QuestionPanel key={questions[step.index].id} question={questions[step.index]}
          progress={step.retrying ? '复练' : `第 ${step.index + 1} / ${questions.length} 题`} heading={heading} onRate={rate} />
          : <div className="gmv-interview-content">
              <h2 ref={heading} tabIndex={-1}>本轮练习回顾</h2>
              <p>{needsReview ? '挑一道待复练的题，再用自己的话讲一遍。' : '这轮每道题都标记为能讲清楚。'}</p>
              <ul className="gmv-interview-results">
                {questions.map((question, index) => {
                  const assessment = assessments[question.id]
                  return (
                    <li key={question.id}>
                      <strong>{question.title}</strong>
                      <span>{assessment && assessmentLabel[assessment]}</span>
                      {assessment === 'review' && <Button size="small" aria-label={`复练${question.title}`}
                        onClick={() => setStep({ index, retrying: true })}>复练这题</Button>}
                    </li>
                  )
                })}
              </ul>
              <Button onClick={() => {
                setAssessments({})
                setStep({ index: 0, retrying: false })
              }}>再练一轮</Button>
            </div>}
      </DataSurface>

      <DataSurface title="我的已发布日报" label="我的已发布日报" className="gmv-interview-source">
        <dl>
          <div><dt>业务日期</dt><dd>{report.dt}</dd></div>
          <div><dt>版本</dt><dd>{report.late ? '更正版' : '首版'}</dd></div>
          <div><dt>发布时间</dt><dd>{formatDateTime(report.at)}</dd></div>
        </dl>
        <Link to={gmvWorkspacePath}>查看成交日报实训</Link>
      </DataSurface>
    </div>
  )
}

function QuestionPanel({ question, progress, heading, onRate }: {
  question: Question; progress: string; heading: RefObject<HTMLHeadingElement>; onRate: (result: Assessment) => void
}) {
  const [answer, setAnswer] = useState('')
  const [revealed, setRevealed] = useState(false)
  const comparison = useRef<HTMLHeadingElement>(null)
  const answerId = useId()

  useLayoutEffect(() => {
    if (revealed) comparison.current?.focus()
  }, [revealed])

  return (
    <div className="gmv-interview-content">
      <header className="gmv-interview-question-heading">
        <div className="gmv-interview-avatar"><VirtualTeacher /></div>
        <div>
          <p>{progress}</p>
          <h2 ref={heading} tabIndex={-1}>{question.title}</h2>
        </div>
      </header>
      <p className="gmv-interview-prompt">{question.prompt}</p>
      {revealed ? (
        <div className="gmv-interview-review">
          <section aria-label="对照要点">
            <h3 tabIndex={-1} ref={comparison}>对照要点</h3>
            <ul>{question.checks.map((check) => <li key={check}>{check}</li>)}</ul>
          </section>
          {!!question.evidence?.length && <section className="gmv-interview-evidence" aria-label="我的日报证据">
            <h3>我的日报证据</h3>
            <ul>{question.evidence.map((line) => <li key={line}>{line}</li>)}</ul>
          </section>}
          {answer.trim() && <details>
            <summary>回看我的口述提纲</summary>
            <p className="gmv-interview-note">{answer.trim()}</p>
          </details>}
          <fieldset className="gmv-interview-assessment">
            <legend>你能用自己的话把这题讲清楚吗？</legend>
            <Space size={8} wrap>
              <Button type="primary" onClick={() => onRate('clear')}>我能讲清楚</Button>
              <Button onClick={() => onRate('review')}>还要再练</Button>
            </Space>
          </fieldset>
        </div>
      ) : (
        <div className="gmv-interview-answer">
          <label htmlFor={answerId}>口述提纲（可选）</label>
          <Input.TextArea id={answerId} value={answer} rows={4} maxLength={2000}
            aria-describedby={`${answerId}-hint`} onChange={(event) => setAnswer(event.target.value)} />
          <p id={`${answerId}-hint`}>先试着大声说一遍。提纲只保留在当前题，由你自己对照和判断。</p>
          <Button type="primary" onClick={() => setRevealed(true)}>答完了，查看要点</Button>
        </div>
      )}
    </div>
  )
}
