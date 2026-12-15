import { useState } from 'react'
import { Alert, Button, Popconfirm, Space, Tag } from 'antd'
import { ArrowLeftOutlined, CheckCircleFilled, ReloadOutlined } from '@ant-design/icons'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuthSession } from '@/hooks/useAuthSession'
import { ErrorState, LoadingState } from '@/components/FeedbackState'
import DataSurface from '@/components/DataSurface'
import PageHeader from '@/components/PageHeader'
import type { GmvStage, GmvWorkspace } from '@/api/gmvWorkspace'
import { formatDateTime } from '@/utils/format'
import OrderReview from './OrderReview'
import { QueryTable, SqlEditor } from './QueryPanel'
import { correctionLines, deliveryLine, nextStep, projectPath, reportNumbers, stageCopy, stageInput, stages } from './gmvFlow'
import { useGmvDrafts } from './useGmvDrafts'
import { useGmvWorkspace } from './useGmvWorkspace'
import './gmv.css'

type Step = GmvStage | 'publish'

export default function GmvWorkspacePage() {
  const session = useAuthSession()
  return <Workspace key={session.generation} userId={session.user?.id} />
}

function Workspace({ userId }: { userId?: number }) {
  const [params] = useSearchParams()
  const back = params.get('lesson') === 'warehouse' ? projectPath + '?lesson=warehouse' : projectPath
  const { state, execute, busy, error } = useGmvWorkspace()
  const [selected, select] = useState<Step>()
  const { drafts, updateDrafts, local } = useGmvDrafts(userId)
  const [lastAction, setLastAction] = useState<'preview' | 'save'>()
  const loading = !!busy
  const refresh = async () => {
    const result = await execute()
    if (result) {
      select(nextStep(result))
      setLastAction(undefined)
    }
  }
  if (!state) return error ? <ErrorState title="无法打开实训工作区" description={error} onRetry={() => void refresh()} />
    : <LoadingState rows={7} />

  const step = selected ?? nextStep(state)
  const changeStep = (target: Step) => {
    select(target)
    setLastAction(undefined)
  }
  async function advance(action: 'publish' | 'late' | 'replay', revision: number) {
    const result = await execute({ action, revision })
    if (result) {
      updateDrafts()
      changeStep(nextStep(result))
    }
  }

  const saved = step === 'publish' ? undefined : state.stages[step]
  const copy = step === 'publish' ? undefined : stageCopy[step]
  const input = step === 'publish' ? undefined : stageInput(state, step)
  const sql = step === 'publish' ? '' : drafts[step] ?? saved?.sql ?? stageCopy[step].starter
  const run = lastAction && state.run?.stage === step ? state.run : undefined
  const result = run?.result ?? (!run && saved && !saved.stale && saved.sql === sql ? saved.result : undefined)
  const modify = (value: string) => {
    if (step !== 'publish') {
      const original = saved?.sql ?? stageCopy[step].starter
      updateDrafts(step, value === original ? undefined : value)
    }
    setLastAction(undefined)
  }
  const runSql = async (action: 'preview' | 'save') => {
    if (step === 'publish') return
    const updated = await execute({ action, revision: state.revision, stage: step, sql })
    if (!updated) return
    select(step)
    setLastAction(action)
    if (action === 'save' && updated.run?.passed) {
      updateDrafts(step)
    }
  }
  const dirty = (stage: GmvStage) => drafts[stage] !== undefined &&
    drafts[stage] !== (state.stages[stage]?.sql ?? stageCopy[stage].starter)
  const unsaved = stages.some(dirty)
  const submitted = saved && !saved.stale && sql === saved.sql
  const next = step === 'clean' ? 'store' : step === 'store' ? 'daily' : 'publish'
  const save = <Button type="primary" disabled={loading || !sql.trim() || !!submitted}
    loading={busy === 'save'} onClick={() => void runSql('save')}>校验并保存</Button>

  return (
    <div className="gmv-workspace">
      <PageHeader title="成交日报" description="运营要核对 8 月 1 日的成交额。请从订单更新记录做出一份不重复计数的日报。"
        meta={<Space wrap><Tag color="blue">模拟数据</Tag><span>业务日期 {state.dt}</span>
          <span>{state.late ? '已收到次日更正' : '首批订单'}</span></Space>}
        extra={<Space wrap>
          <Link to={back}><ArrowLeftOutlined /> 返回实战项目</Link>
          <Button icon={<ReloadOutlined />} disabled={loading} onClick={() => void refresh()}>刷新进度</Button>
        </Space>}
      />
      {error && <Alert type="warning" message={error} showIcon />}
      <nav className="gmv-steps" aria-label="日报开发步骤">
        {([...stages, 'publish'] as const).map((key, i) => {
          const record = key === 'publish' ? state.published : state.stages[key]
          const enabled = key === 'publish' ? nextStep(state) === 'publish' : !!stageInput(state, key)
          const status = key === 'publish'
            ? !enabled ? '等上一步' : record && !record.stale ? '已发布' : '待发布'
            : dirty(key) ? '未保存' : record?.stale ? '待重算' : record ? '已保存' : enabled ? '可操作' : '等上一步'
          return (
            <button type="button" key={key} disabled={!enabled || loading} aria-current={step === key ? 'step' : undefined}
              onClick={() => changeStep(key)}>
              {record && !record.stale ? <CheckCircleFilled /> : <span>{i + 1}</span>}
              <strong>{key === 'publish' ? '核对发布' : stageCopy[key].title}</strong>
              <small>{status}</small>
            </button>
          )
        })}
      </nav>

      {step === 'publish' ? (
        <Publish state={state} disabled={loading || unsaved} unsaved={unsaved} back={back}
          onAction={(action) => void advance(action, state.revision)} />
      ) : copy && input && (
        <>
          <div className="gmv-development">
            <DataSurface title="这一步要做什么" label="工作要求"
              extra={<Link target="_blank" rel="noopener noreferrer" to={`/learning/course/${copy.lesson}`}>读讲义 ↗</Link>}>
              <p>{copy.request}</p>
              {state.late && step === 'clean' && <p>凌晨又收到一条更新。先看它的业务日期和订单号，再判断要重算哪一天。</p>}
              <p className="gmv-muted">按以下顺序输出字段</p>
              <code>{copy.fields}</code>
              <details key={step} className="gmv-hint"><summary>需要一点提示</summary><p>{copy.hint}</p></details>
            </DataSurface>
            <SqlEditor title={copy.title} description={`输入 ${copy.input} → 保存为 ${copy.output}`}
              controls={<span className="gmv-muted">{dirty(step)
                ? local ? '草稿仅保存在本标签页' : '草稿未暂存，离开前请复制 SQL'
                : '只读查询 · PostgreSQL'}</span>}
              connection={<Tag>个人实训库</Tag>} rows={8}
              sql={sql} onChange={modify} onClear={() => modify('')} locked={loading}
              running={busy === 'preview'} runLabel="试跑" onRun={() => void runSql('preview')}
              actions={save}
            />
          </div>
          <div className="gmv-result-bar" aria-live="polite">
            <div>
              {run && !run.passed ? <span role="alert">{run.message}</span>
                : submitted ? <strong>{copy.output} 已保存，下一步可以读取这份结果。</strong>
                  : run?.passed ? '试跑通过。点击“校验并保存”后，下游才会使用这份结果。'
                    : saved?.stale ? '上游已更新。已填入上次保存的 SQL，请用新数据重跑。'
                      : saved ? '保存修改后，后续汇总和已发布的日报需要重新核对。'
                        : '先查看下方数据。改写查询后试跑，核对无误再保存。'}
            </div>
            <Space wrap>
              {dirty(step) && <Button size="small" disabled={loading} onClick={() => modify(saved?.sql ?? copy.starter)}>
                {saved ? '恢复已保存 SQL' : '恢复初始查询'}
              </Button>}
              {submitted && <Button type="primary" disabled={loading} onClick={() => changeStep(next)}>
                下一步 · {next === 'publish' ? '核对发布' : stageCopy[next].title}
              </Button>}
            </Space>
          </div>
          {result && <DataSurface title={`${submitted ? '已保存结果' : '试跑结果'} · ${result.rows.length} 行${result.truncated ? '（仅展示部分）' : ''}`}
            label="运行结果" extra={run?.durationMs != null ? `${run.durationMs} ms` : null}>
            <QueryTable result={result} compact />
          </DataSurface>}
          <DataSurface title={`输入数据 · ${copy.input}`} label="输入数据" extra={`${input.rows.length} 行`}
            description={step === 'clean'
              ? 'dt 是业务日期，updated_at 是更新时间。quantity 是件数，unit_price 是单价，is_deleted 为 true 表示已删除。'
              : '这里展示的是你上一步保存的实际结果。'}>
            <QueryTable result={input} compact />
          </DataSurface>
        </>
      )}
    </div>
  )
}

function Publish({ state, disabled, unsaved, back, onAction }: {
  state: GmvWorkspace; disabled: boolean; unsaved: boolean; back: string
  onAction: (action: 'publish' | 'late' | 'replay') => void
}) {
  const daily = reportNumbers(state.stages.daily)
  const published = state.published && !state.published.stale
  const clean = state.stages.clean!.result
  const store = state.stages.store!.result
  const sum = (table: typeof clean) => (table.rows.reduce((total, row) => total + Math.round(Number(row[3]) * 100), 0) / 100).toFixed(2)
  const cleanTotal = sum(clean)
  const storeTotal = sum(store)
  const changes = correctionLines(state)
  const matches = cleanTotal === daily?.amount && storeTotal === daily.amount && String(clean.rows.length) === daily.orders
  return (
    <>
      <DataSurface title={published ? '已模拟发布' : '发布前对账'} label="发布前对账"
        description="核对明细、门店和日报三层的金额。模拟发布只在你的项目内生效。">
        <div className="gmv-checks">
          <div>订单明细 · {clean.rows.length} 笔<strong>{cleanTotal} 元</strong></div>
          <div>门店汇总 · {store.rows.length} 家<strong>{storeTotal} 元</strong></div>
          <div>成交日报 · {daily?.orders} 笔<strong>{daily?.amount} 元</strong></div>
        </div>
        <p>{matches ? '订单数和三层金额核对一致。' : '金额或笔数对不上，请回到上一步检查。'}</p>
        {changes.length > 0 && <div className="gmv-impact">
          <strong>次日更正影响</strong>
          {changes.map((line) => <p key={line}>{line}</p>)}
        </div>}
        {state.published && <p className="gmv-muted">{deliveryLine(state)} · {formatDateTime(state.published.at)}</p>}
        {unsaved && <p role="alert">请回到标有“未保存”的步骤，保存或恢复 SQL 后再继续。</p>}
        <Space wrap>
          {!published && <Button type="primary" disabled={disabled || !matches} onClick={() => onAction('publish')}>模拟发布日报</Button>}
          {published && !state.late && <Button type="primary" disabled={disabled} onClick={() => onAction('late')}>接收次日更正</Button>}
          {published && state.late && <Popconfirm title="从首批数据重新练习？" description="保留三步 SQL 和上次发布记录，需要重新计算。"
            okText="重新练习" cancelText="取消" onConfirm={() => onAction('replay')}>
            <Button disabled={disabled}>重新练习</Button>
          </Popconfirm>}
          <Link to={back}>回项目写交接单</Link>
        </Space>
      </DataSurface>
      <OrderReview key={state.stages.daily?.revision} state={state} />
      <DataSurface title="各步执行记录" label="执行记录">
        {stages.map((key) => {
          const record = state.stages[key]!
          return <details key={key} className="gmv-hint">
            <summary>{stageCopy[key].input} → {stageCopy[key].output} · {record.result.rows.length} 行 · {formatDateTime(record.at)}</summary>
            <pre className="learn-review-text">{record.sql}</pre>
            <QueryTable result={record.result} compact />
          </details>
        })}
      </DataSurface>
    </>
  )
}
