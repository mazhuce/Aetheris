import { useId, useLayoutEffect, useRef, useState } from 'react'
import { Button, Input, Space } from 'antd'
import { useAuthSession } from '@/hooks/useAuthSession'
import type { GmvEvidence } from './gmvEvidence'
import './gmv-resume.css'

type Format = 'resume' | 'spoken'
type Output = 'clipboard' | 'file'

interface GmvResumeProps {
  evidence: GmvEvidence
  verify: () => Promise<boolean>
}

function draft({ dt, orderCount, storeCount, amount, firstBatch, correction, late }: GmvEvidence, format: Format) {
  const result = `${dt} 日报覆盖 ${storeCount} 家门店、${orderCount} 笔订单，成交额 ${amount} 元。`
  const comparison = firstBatch[0]
  const revised = late ? correction[0] : undefined
  if (format === 'resume') {
    return [
      '成交日报｜数据开发模拟项目',
      '· 用 SQL 按订单号保留最新版本，剔除无效订单，依次生成门店汇总与平台日报。',
      `· 完成模拟发布，订单明细、门店汇总与平台日报的笔数和金额一致。${result}`,
      comparison && `· 首批对账结果显示，${comparison}`,
      revised && `· 根据次日更正重算并发布。${revised}`
    ].filter(Boolean).join('\n')
  }
  return [
    '我用模拟订单做了一份成交日报。原始记录里，同一订单可能更新多次。我用 SQL 先按订单号取最新一条，再判断订单是否有效，把订单金额先按门店汇总，再合成平台日报。',
    `这份日报的笔数和金额可以从订单明细逐店加总来核对。${result}`,
    comparison && `对比同一批订单的旧日报和首版，${comparison}`,
    revised && `次日收到更正后，我按订单所属的业务日期重算并重新发布。${revised}`
  ].filter(Boolean).join('\n\n')
}

export default function GmvResume(props: GmvResumeProps) {
  const { generation } = useAuthSession()
  const { dt, revision, at } = props.evidence
  return <ResumePanel key={JSON.stringify([generation, dt, revision, at])} {...props} />
}

function ResumePanel({ evidence, verify }: GmvResumeProps) {
  const panelId = useId()
  const [open, setOpen] = useState(false)
  const [format, setFormat] = useState<Format>('resume')
  const [pending, setPending] = useState<Output>()
  const [status, setStatus] = useState('')
  const active = useRef(false)
  const running = useRef(false)
  const content = draft(evidence, format)

  useLayoutEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])

  const output = async (destination: Output) => {
    if (running.current) return
    running.current = true
    setStatus('')
    setPending(destination)
    try {
      const confirmed = await Promise.resolve().then(verify).catch(() => false)
      if (!confirmed || !active.current) return
      if (destination === 'clipboard') {
        await navigator.clipboard.writeText(content)
        if (active.current) setStatus('已复制')
      } else {
        const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = format === 'resume' ? '成交日报项目简历.txt' : '成交日报面试口述稿.txt'
        link.hidden = true
        try {
          document.body.append(link)
          link.click()
          setStatus('已发起下载')
        } finally {
          link.remove()
          window.setTimeout(() => URL.revokeObjectURL(url), 1000)
        }
      }
    } catch {
      if (active.current) setStatus(destination === 'clipboard'
        ? '浏览器未能复制，可以下载 TXT。' : '下载失败，请重试。')
    } finally {
      running.current = false
      if (active.current) setPending(undefined)
    }
  }

  return (
    <section className="gmv-resume" aria-label="成交日报简历">
      <Button size="small" aria-expanded={open} aria-controls={panelId} disabled={!!pending}
        onClick={() => { setOpen((value) => !value); setStatus('') }}>整理简历</Button>
      <div id={panelId} hidden={!open}>
        {open && <div className="gmv-resume-panel">
          <Space size={8} wrap role="group" aria-label="简历格式">
            <Button size="small" type={format === 'resume' ? 'primary' : 'default'} aria-pressed={format === 'resume'}
              disabled={!!pending} onClick={() => { setFormat('resume'); setStatus('') }}>简历条目</Button>
            <Button size="small" type={format === 'spoken' ? 'primary' : 'default'} aria-pressed={format === 'spoken'}
              disabled={!!pending} onClick={() => { setFormat('spoken'); setStatus('') }}>面试口述稿</Button>
          </Space>
          <Input.TextArea aria-label="简历内容" readOnly autoSize={{ minRows: 4, maxRows: 10 }} value={content} />
          <div className="gmv-resume-actions">
            <Button loading={pending === 'clipboard'} disabled={!!pending} onClick={() => void output('clipboard')}>复制文本</Button>
            <Button loading={pending === 'file'} disabled={!!pending} onClick={() => void output('file')}>下载 TXT</Button>
            <span role="status">{status}</span>
          </div>
        </div>}
      </div>
    </section>
  )
}
