import { isValidElement, useEffect, useRef, useState, type ReactNode } from 'react'
import type { ExtraProps } from 'react-markdown'
import { Button, Input } from 'antd'
import { EditOutlined, PlayCircleOutlined } from '@ant-design/icons'
import { previewCourseExample, type CourseExampleResult } from '@/api/courseExamples'
import { checkExercise, referenceSql, sqlExercises, type SqlExercise } from './courseSqlExercises'

function errorMessage(reason: unknown) {
  const response = (reason as {
    response?: { status: number; data?: { message?: string }; headers?: Record<string, string> }
  })?.response
  if (response?.status === 429) {
    const seconds = Number(response.headers?.['retry-after'])
    if (Number.isInteger(seconds) && seconds > 0) return `操作较频繁，请在 ${seconds} 秒后再试。你的修改仍在这里。`
    return response.data?.message || '当前请求较多，请稍后再试。你的修改仍在这里。'
  }
  return (response?.status === 400 && response.data?.message) || '暂时无法运行示例，请稍后重试。你的修改仍在这里。'
}

function CourseSqlExample({ id, source, exercise }: { id?: string; source: string; exercise?: SqlExercise }) {
  const [exampleSql, setExampleSql] = useState(source)
  const [answerSql, setAnswerSql] = useState(source)
  const [practicing, setPracticing] = useState(false)
  const active = practicing ? exercise : undefined
  const sql = active ? answerSql : exampleSql
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [result, setResult] = useState<CourseExampleResult>()
  const [error, setError] = useState('')
  const pending = useRef<AbortController>()

  useEffect(() => () => pending.current?.abort(), [])

  function change(next: string) {
    if (active) setAnswerSql(next)
    else setExampleSql(next)
    setResult(undefined)
    setError('')
  }

  function switchMode() {
    setResult(undefined)
    setError('')
    setPracticing(!practicing)
  }

  async function run() {
    if (pending.current || !sql.trim()) return
    const request = new AbortController()
    pending.current = request
    setBusy(true)
    setResult(undefined)
    setError('')
    try {
      const output = await previewCourseExample(sql, request.signal, () => setRetrying(true))
      if (!request.signal.aborted) setResult(output)
    } catch (reason) {
      if (request.signal.aborted) return
      setError(errorMessage(reason))
    } finally {
      pending.current = undefined
      if (!request.signal.aborted) {
        setBusy(false)
        setRetrying(false)
      }
    }
  }

  const feedback = active && result && checkExercise(active, result)
  return (
    <section className="course-example" id={id && 'example-' + id} aria-label={active ? 'SQL 变式练习' : 'SQL 示例'}>
      {active && (
        <div className="course-example-task">
          <strong>换个需求试试</strong>
          <p>{active.task}</p>
          <span>只核对当前样本的行列、顺序和数值，不计入实训成绩。</span>
        </div>
      )}
      {editing || active ? (
        <Input.TextArea autoFocus={!active} aria-label={active ? '练习 SQL' : '修改 SQL 示例'} value={sql} readOnly={busy} maxLength={4000}
          spellCheck={false} rows={Math.min(18, Math.max(6, sql.split('\n').length))}
          onChange={(event) => change(event.target.value)} />
      ) : <pre><code>{sql}</code></pre>}
      <div className="course-example-actions">
        <Button icon={<PlayCircleOutlined aria-hidden />} type="primary" onClick={() => void run()} loading={busy} disabled={!sql.trim()}>
          {active ? '运行并核对' : '运行示例'}
        </Button>
        {!active && <Button icon={<EditOutlined aria-hidden />} disabled={busy} onClick={() => setEditing(!editing)}>
          {editing ? '收起编辑' : '修改 SQL'}
        </Button>}
        {exercise && <Button disabled={busy} onClick={switchMode}>{active ? '返回示例' : '变式练习'}</Button>}
        {sql !== source && <Button type="text" disabled={busy} onClick={() => change(source)}>{active ? '重置练习' : '恢复示例'}</Button>}
        {!active && <span>PostgreSQL · 只读样本 · 不计分</span>}
      </div>
      {retrying && <p role="status">服务暂时不可用，正在重试一次…</p>}
      {error && <p role="alert">{error}</p>}
      {result && (
        <div className="course-example-output" role="status">
          {feedback && <p className={feedback.matches ? 'is-correct' : 'is-incorrect'}>{feedback.message}</p>}
          {result.rows.length === 0 ? '查询成功，没有符合条件的行。' : (
            <table>
              <caption>{result.truncated ? '只展示前 50 行' : '返回 ' + result.rows.length + ' 行'}</caption>
              <thead><tr>{result.columns.map((name, i) => <th key={i} scope="col">{name}</th>)}</tr></thead>
              <tbody>
                {result.rows.map((row, i) => (
                  <tr key={i}>{row.map((cell, j) => <td key={j}>{cell ?? <em>NULL</em>}</td>)}</tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      {active && (
        <div className="course-example-help">
          <details><summary>给我一点提示</summary><p>{active.hint}</p></details>
          <details>
            <summary>查看参考写法</summary>
            <pre><code>{referenceSql(source, active)}</code></pre>
          </details>
        </div>
      )}
    </section>
  )
}

// 只有编辑明确标记为 course-sql 的完整查询可以运行。其他方言和不完整片段始终按原样显示。
export function CourseCodeBlock({ children, node }: { children?: ReactNode } & ExtraProps) {
  if (isValidElement<{ className?: string; children?: ReactNode }>(children)
    && children.props.className === 'language-course-sql' && typeof children.props.children === 'string') {
    const code = node?.children[0]
    const id = code?.type === 'element' ? (code.data as { meta?: string } | undefined)?.meta : undefined
    return <CourseSqlExample id={id} source={children.props.children.trimEnd()} exercise={id ? sqlExercises[id] : undefined} />
  }
  return <pre>{children}</pre>
}
