import { projectBriefs } from './projectBriefs'
import type { ProgressView, ProjectView } from '@/api/learning'
import { projectStepLabel } from '../development/sql/gmvFlow'
import type { GmvEvidence } from './gmvEvidence'

export interface LabEvidence {
  pathTitle: string
  code: string
  title: string
  level: string
  score: number
}

export interface PortfolioSnapshot {
  progress: ProgressView
  projects: ProjectView[]
  labEvidence?: LabEvidence[]
  gmvEvidence?: GmvEvidence
  username?: string
  generatedAt?: Date
  evidenceOrigin?: string
}

function tableCell(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/[|\[\]]/g, '\\$&').replace(/[\r\n]+/g, ' ')
}

export function buildPortfolioMarkdown({
  progress,
  projects,
  labEvidence = [],
  gmvEvidence,
  username,
  evidenceOrigin,
  generatedAt = new Date()
}: PortfolioSnapshot): string {
  const lines: string[] = []
  lines.push('# Aetheris 学习与求职证据包', '')
  lines.push(`- 学员：${tableCell(username || '未署名')}`)
  lines.push(`- 生成时间：${generatedAt.toLocaleString('zh-CN', { hour12: false })}`)
  lines.push(`- 完成进度：${progress.completed}/${progress.total}（${progress.percent}%），通过任务均分 ${progress.averageScore}`)
  lines.push('', '> 记录来自平台练习判分与模拟项目，不代表企业部署、第三方认证或雇佣承诺。', '')
  if (gmvEvidence) {
    const { dt, late, at, storeCount, orderCount, amount, firstBatch, correction } = gmvEvidence
    lines.push('## 成交日报 · 数据开发模拟项目', '',
      `- 业务日 ${dt}，模拟发布${late ? '更正版' : '首版'}，发布时间 ${at}`,
      '- 按订单号取最新状态，排除已删除和数量不为正的订单，再汇总门店和平台成交额。',
      `- 本版结果为 ${storeCount} 家门店、${orderCount} 笔订单、${amount} 元。`, '')
    if (firstBatch.length) lines.push('### 首批对账', '', ...firstBatch.map((line) => '- ' + tableCell(line)), '')
    if (correction.length) lines.push('### 次日更正', '', ...correction.map((line) => '- ' + tableCell(line)), '')
  }
  lines.push('## 能力清单', '', '| 能力 | 等级 | 通过任务 | 最佳得分 |', '| --- | --- | --- | --- |')
  const earnedSkills = progress.skills.filter((skill) => skill.passedLabs > 0)
  if (earnedSkills.length === 0) {
    lines.push('| （暂无） |  |  |  |')
  } else {
    for (const skill of earnedSkills) {
      lines.push(`| ${tableCell(skill.title)} | ${tableCell(skill.level)} | ${skill.passedLabs}/${skill.labs} | ${skill.bestScore} |`)
    }
  }
  lines.push('', '## 已完成任务', '')
  if (labEvidence.length === 0) {
    lines.push('- （暂无已完成任务）')
  } else {
    lines.push('| 路径 | 任务 | 等级 | 最佳得分 |', '| --- | --- | --- | --- |')
    for (const lab of labEvidence) {
      const title = tableCell(lab.title)
      const task = evidenceOrigin ? `[${title}](${evidenceOrigin}/learning/labs/${encodeURIComponent(lab.code)})` : title
      lines.push(`| ${tableCell(lab.pathTitle)} | ${task} | ${tableCell(lab.level)} | ${lab.score} |`)
    }
  }
  lines.push('', '## 项目练习记录', '')
  if (projects.length === 0) {
    lines.push('- （暂无已参与项目）')
  } else {
    for (const project of projects) {
      lines.push(`### ${projectBriefs[project.code]?.title ?? project.title}（${project.level}）`)
      const request = projectBriefs[project.code]?.request ?? project.summary
      if (request) lines.push('', request)
      if (project.labCount) lines.push('', `- 练习进度：${project.passedLabs}/${project.labCount}`)
      if (project.code === 'proj-gmv' && project.workspaceStep) {
        lines.push(`- 数据工作区：${projectStepLabel(project.workspaceStep)}`)
      }
      if (evidenceOrigin) lines.push(`- [查看项目任务记录](${evidenceOrigin}/learning/projects/${encodeURIComponent(project.code)})`)
      lines.push(`- 项目交付要求：${project.deliverables.length ? project.deliverables.join('、') : '暂无'}`)
      lines.push('')
    }
  }
  lines.push('## 凭证', '')
  if (progress.credentials.length === 0) {
    lines.push('- （暂无凭证）')
  } else {
    for (const credential of progress.credentials) {
      lines.push(`- ${credential.title}（${new Date(credential.issuedAt).toLocaleDateString('zh-CN')}）`)
    }
  }
  return lines.join('\n') + '\n'
}
