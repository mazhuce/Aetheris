import { useId, useState, type FormEvent } from 'react'
import { Button, Input, Radio } from 'antd'
import DataSurface from '@/components/DataSurface'
import { matchesField, type CourseCase } from './courseCase'
import './course-case.css'

interface Props {
  task: CourseCase
}

// 这是课堂推演，不申请集群权限、不上传输入，也不计入服务端实训成绩。
export default function CourseCasePanel({ task }: Props) {
  const key = useId()
  const [values, setValues] = useState<string[]>(() => task.fields.map(() => ''))
  const [checked, setChecked] = useState(false)
  const [choice, setChoice] = useState<number>()
  const [decision, setDecision] = useState<number>()
  const outcomes = task.fields.map((field, i) => matchesField(values[i], field.answer))
  const ready = checked && outcomes.every(Boolean)
  const passed = ready && decision === task.decision.answer

  function submit(event: FormEvent) {
    event.preventDefault()
    setChecked(true)
  }
  function reset() {
    setValues(task.fields.map(() => ''))
    setChecked(false)
    setChoice(undefined)
    setDecision(undefined)
  }

  return (
    <DataSurface label="模拟工单" className="course-case"
      title={'模拟工单 · ' + task.title}
      description="按这份模拟记录核对数据，再做处理决定。仅供本章练习，离开后清空，不计入实训成绩。"
      extra={checked && <Button type="text" size="small" onClick={reset}>重新练习</Button>}>
      <p>{task.brief}</p>
      <div className="case-sheet" tabIndex={0} role="region" aria-label="工单数据">
        <table>
          <thead><tr>{task.columns.map((heading) => <th key={heading} scope="col">{heading}</th>)}</tr></thead>
          <tbody>{task.rows.map((row, index) => (
            <tr key={index}>{row.map((cell, i) => <td key={i}>{cell}</td>)}</tr>
          ))}</tbody>
        </table>
      </div>
      <form onSubmit={submit}>
        {task.fields.map((field, i) => {
          const id = key + '-' + i
          const correct = checked && outcomes[i]
          return (
            <div className="case-field" key={field.label}>
              <label htmlFor={id}>{field.label}{field.unit && '（' + field.unit + '）'}</label>
              <Input id={id} value={values[i]} maxLength={64} autoComplete="off"
                aria-describedby={checked ? id + '-feedback' : undefined}
                aria-invalid={checked && !correct}
                status={checked && !correct ? 'error' : undefined}
                onChange={(event) => {
                  setValues(values.map((v, j) => i === j ? event.target.value : v))
                  setChecked(false)
                  setChoice(undefined)
                  setDecision(undefined)
                }} />
              {checked && (
                <div className="case-feedback" id={id + '-feedback'}>
                  <p>{correct ? '正确。' + field.explanation : '再看看。' + field.hint}</p>
                  {!correct && <details>
                    <summary>查看核对过程</summary>
                    <p>{field.explanation}　应填 {field.answer}{field.unit && ' ' + field.unit}。</p>
                  </details>}
                </div>
              )}
            </div>
          )
        })}
        {!ready && <Button htmlType="submit" type="primary" disabled={checked || values.some((v) => !v.trim())}>核对记录</Button>}
        <span className="case-summary" role="status">
          {checked && (ready ? passed ? '记录和处理方案都已核对。' : '记录全部核对正确。请选择下一步。'
            : `已核对正确 ${outcomes.filter(Boolean).length} / ${outcomes.length} 项，请根据提示修改。`)}
        </span>
      </form>
      {ready && (
        <div className="case-decision">
          <h3 id={key + '-decision'}>{task.decision.question}</h3>
          <Radio.Group value={choice} aria-labelledby={key + '-decision'} disabled={passed}
            onChange={(event) => { setChoice(event.target.value); setDecision(undefined) }}>
            {task.decision.choices.map(([label], i) => <Radio key={i} value={i}>{label}</Radio>)}
          </Radio.Group>
          {!passed && <Button type="primary" onClick={() => setDecision(choice)} disabled={choice === undefined || choice === decision}>
            确认处理方案
          </Button>}
          {decision !== undefined && <p role="status" className={passed ? 'case-pass' : 'case-retry'}>
            <strong>{passed ? '工单练习完成。' : '这个处理会带来问题。'}</strong>
            {task.decision.choices[decision][1]}
          </p>}
        </div>
      )}
    </DataSurface>
  )
}
