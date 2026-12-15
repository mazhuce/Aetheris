import { useState } from 'react'
import { Button, Checkbox, Input, Popconfirm, Space } from 'antd'
import { DownloadOutlined } from '@ant-design/icons'
import type { ProjectDetail } from '@/api/learning'
import type { GmvWorkspace } from '@/api/gmvWorkspace'
import { firstBatchEvidence, firstBatchReview } from '@/pages/development/sql/firstBatchReview'
import { correctionLines, deliveryLine, stageCopy, stages } from '@/pages/development/sql/gmvFlow'
import DataSurface from '@/components/DataSurface'
import { exerciseProgress, projectBriefs, projectExercises, projectLabs } from './projectBriefs'
import { amountFields, hasAmounts, readAmounts, reconcile, type Amounts } from './orderReconciliation'
import './project-handover.css'

const fields = [
  { key: 'conclusion', label: '给同事的结论', prompt: '用一两句话回答最初的问题，写清数字和适用范围。',
    gmv: '8 月 1 日开会建议用哪个金额？它包含哪些订单？' },
  { key: 'evidence', label: '核对过程和依据', prompt: '用了哪几张表、哪些日期和筛选条件？挑一个例子，让同事也能算一遍。',
    gmv: '按订单号列出差异，解释留下了哪条记录、为什么。' },
  { key: 'followup', label: '后续处理', prompt: '还有什么没查清？需要谁做什么，处理后怎么复查？',
    gmv: '建议改哪一步？哪些日期要重算，结果怎样复查，要通知谁？' }
] as const

type Draft = Record<typeof fields[number]['key'], string> & { amounts?: Amounts }
const blank: Draft = { conclusion: '', evidence: '', followup: '' }

function readDraft(key?: string) {
  if (!key) return { draft: blank, message: '当前未识别账号，离开前请导出。' }
  try {
    const saved = sessionStorage.getItem(key)
    if (!saved) return { draft: blank, message: '草稿只在当前标签页保存，关闭前请导出。' }
    const parsed = JSON.parse(saved)
    if (fields.every((field) => typeof parsed?.[field.key] === 'string')) {
      const { conclusion, evidence, followup } = parsed
      return { draft: { conclusion, evidence, followup, amounts: readAmounts(parsed.amounts) } as Draft, message: '已恢复当前标签页的草稿，关闭前请导出。' }
    }
  } catch {
    // 浏览器可能禁用存储，仍然允许填写和导出。
  }
  return { draft: blank, message: '无法读取草稿，离开前请导出。' }
}

function markdownText(text: string) {
  return text.replace(/([\\`*_{}[\]()<>#!|~])/g, '\\$1').replace(/[\r\n]+/g, ' ')
}

export function buildHandoverMarkdown(project: ProjectDetail, draft: Draft, workspace?: GmvWorkspace, includeSql = false) {
  const brief = projectBriefs[project.code]
  const review = workspace?.published && !workspace.published.stale ? firstBatchReview(workspace) : undefined
  const { passedLabs, labCount } = exerciseProgress(project)
  const request = brief?.request ?? project.scenario ?? project.summary
  const lines = [
    `# ${markdownText(brief?.title ?? project.title)} · 工作交接单`,
    '',
    ...(request ? [markdownText(request), ''] : []),
    '## 平台练习记录',
    '',
    `通过 ${passedLabs}/${labCount} 道练习。此处只统计单题，交接内容需人工复核。`,
    '',
    ...projectLabs(project).map((lab) => `- ${lab.passed ? '已通过' : '未通过'} · ${markdownText(projectExercises[lab.code]?.title ?? lab.title)}（${markdownText(lab.code)}）`),
    '',
  ]
  if (workspace?.published) {
    lines.push('## 数据工作区模拟发布', '', `业务日 ${workspace.dt} · ${deliveryLine(workspace)}`,
      '', `发布时间 ${workspace.published.at}`, '')
    if (!workspace.published.stale) {
      lines.push(workspace.late ? '已按次日更正重算。' : '首批模拟订单。', '')
      if (review) lines.push('### 旧报表与首版核对', '', ...firstBatchEvidence(review).map((line) => '- ' + markdownText(line)), '')
      if (workspace.firstIssue && workspace.late) {
        lines.push('### 次日更正影响', '', ...correctionLines(workspace).map((line) => '- ' + markdownText(line)), '')
      }
      for (const stage of stages) {
        const record = workspace.stages[stage]
        if (!record || record.stale) continue
        lines.push(`### ${stageCopy[stage].input} → ${stageCopy[stage].output} · ${record.result.rows.length} 行`, '')
        lines.push(record.result.columns.join(' | '), record.result.columns.map(() => '---').join(' | '))
        for (const row of record.result.rows) lines.push(row.map((cell) => markdownText(cell ?? 'NULL')).join(' | '))
        lines.push('')
        if (includeSql) lines.push(...record.sql.split(/\r\n?|\n/).map((line) => `    ${line}`), '')
      }
    } else lines.push('上游数据已变化，请重新生成并发布后再使用。', '')
  }
  lines.push('## 学员填写', '')
  const { amounts } = draft
  if (project.code === 'proj-gmv' && amounts && hasAmounts(amounts)) {
    lines.push('### 2026-08-01 金额核对（学员填写，单位为元）', '')
    for (const [key, label] of amountFields) {
      lines.push(`- ${label}　${markdownText(amounts[key]?.trim() || '待补充')}`)
    }
    lines.push('', reconcile(amounts, review), '')
  }
  for (const { key, label } of fields) {
    // 将手写内容作为纯文本块，避免链接、HTML 或标题混入平台记录。
    const content = (draft[key].trim() || '待补充').split(/\r\n?|\n/).map((line) => `    ${line}`)
    lines.push(`### ${label}`, '', ...content, '')
  }
  return lines.join('\n')
}

interface Props {
  project: ProjectDetail
  userId?: number
  workspace?: GmvWorkspace
}

export default function ProjectHandover({ project, userId, workspace }: Props) {
  const storageKey = userId ? `aetheris.learning.handover.v1.${userId}.${project.code}` : undefined
  return <HandoverEditor key={storageKey ?? project.code} project={project} storageKey={storageKey} workspace={workspace} />
}

function HandoverEditor({ project, storageKey, workspace }: Props & { storageKey?: string }) {
  const [includeSql, setIncludeSql] = useState(false)
  const [{ draft, message }, setState] = useState(() => readDraft(storageKey))
  const amounts = draft.amounts ?? {}
  const review = workspace?.published && !workspace.published.stale ? firstBatchReview(workspace) : undefined
  const hasContent = fields.some(({ key }) => draft[key].trim()) || hasAmounts(amounts)
  const [exportError, setExportError] = useState(false)

  function update(next: Draft) {
    if (!storageKey) {
      setState({ draft: next, message })
      return
    }
    try {
      if (fields.some(({ key }) => next[key]) || hasAmounts(next.amounts)) {
        sessionStorage.setItem(storageKey, JSON.stringify(next))
        setState({ draft: next, message: '草稿已保存在当前标签页，关闭前请导出。' })
      } else {
        sessionStorage.removeItem(storageKey)
        setState({ draft: blank, message: '草稿已清空。' })
      }
    } catch {
      setState({ draft: next, message: '无法更新本地草稿，离开前请导出。' })
    }
  }

  function download() {
    setExportError(false)
    try {
      const blob = new Blob([buildHandoverMarkdown(project, draft, workspace, includeSql)], { type: 'text/markdown;charset=utf-8' })
      const link = document.createElement('a')
      link.download = `handover-${project.code.replace(/[^a-zA-Z0-9_-]/g, '_')}.md`
      link.href = URL.createObjectURL(blob)
      try {
        link.click()
      } finally {
        URL.revokeObjectURL(link.href)
      }
    } catch {
      setExportError(true)
    }
  }

  return (
    <DataSurface title="工作交接单" label="工作交接单" className="project-handover"
      description="交接内容需人工复核。可回到练习查看提交记录。只填教学数据，不要写个人信息、密码或真实业务明细。">
      {workspace?.published && <p className="gmv-delivery">
        模拟发布记录 · {deliveryLine(workspace)}
        {!workspace.published.stale && <Checkbox checked={includeSql} onChange={(event) => setIncludeSql(event.target.checked)}>
          导出时附上三步 SQL
        </Checkbox>}
      </p>}
      {workspace?.published && !workspace.published.stale && workspace.firstIssue && (
        <div className="gmv-impact">
          <strong>次日更正影响</strong>
          {correctionLines(workspace).map((line) => <p key={line}>{line}</p>)}
        </div>
      )}
      {project.code === 'proj-gmv' && (
        <details className="project-reconcile" open={hasAmounts(amounts) || undefined}>
          <summary>核对 8 月 1 日的金额（选填）</summary>
          <p>这里只核对首批订单，先不算次日更正。用旧日报金额减去清洗后金额，按订单号核对差额。单位为元，不计分。</p>
          {review && <details className="gmv-hint">
            <summary>查看工作区的首批订单对照</summary>
            {firstBatchEvidence(review).map((line) => <p key={line}>{line}</p>)}
          </details>}
          <div className="project-amounts">
            {amountFields.map(([key, label]) => (
              <label key={key}>
                {label}
                <Input inputMode="decimal" autoComplete="off" maxLength={16} value={amounts[key] ?? ''}
                  onChange={(event) => update({ ...draft, amounts: { ...amounts, [key]: event.target.value } })} />
              </label>
            ))}
          </div>
          <p aria-live="polite">{reconcile(amounts, review)}</p>
        </details>
      )}
      {fields.map(({ key, label, prompt, gmv }) => (
        <label key={key} className="project-handover-field">
          {label}
          <Input.TextArea value={draft[key]} onChange={(event) => update({ ...draft, [key]: event.target.value })}
            placeholder={project.code === 'proj-gmv' ? gmv : prompt} maxLength={2000} rows={key === 'evidence' ? 4 : 2} />
        </label>
      ))}
      <div className="project-handover-footer">
        <span role="status">{message}</span>
        <Space wrap>
          <Popconfirm title="清空这个项目的交接草稿？" okText="清空" cancelText="取消"
            disabled={!hasContent} onConfirm={() => update(blank)}>
            <Button disabled={!hasContent}>清空草稿</Button>
          </Popconfirm>
          <Button type="primary" icon={<DownloadOutlined />} onClick={download} disabled={!hasContent && !workspace?.published}>导出 Markdown</Button>
        </Space>
      </div>
      {exportError && <p role="alert">导出失败，请复制交接单内容保存。</p>}
    </DataSurface>
  )
}
