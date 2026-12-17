import { useState } from 'react'
import type { GmvScenario, GmvStage } from '@/api/gmvWorkspace'
import { stages } from './gmvFlow'

type Drafts = Partial<Record<GmvStage, string>>

function load(key?: string): Drafts {
  if (!key) return {}
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? '{}')
    const drafts: Drafts = {}
    for (const stage of stages) {
      const text = saved?.[stage]
      if (typeof text === 'string' && text.length <= 4000) drafts[stage] = text
    }
    return drafts
  } catch {
    return {}
  }
}

// 只在当前标签页保留学员手动修改的查询，不把草稿发给其他步骤或写入判分记录。
export function useGmvDrafts(userId?: number, scenario: GmvScenario = 'basic') {
  const suffix = scenario === 'basic' ? '' : '.' + scenario
  const key = userId ? `aetheris.learning.gmv.sql.v1.${userId}${suffix}` : undefined
  const [drafts, setDrafts] = useState(() => load(key))
  const [local, setLocal] = useState(!!key)

  function updateDrafts(stage?: GmvStage, sql?: string) {
    const next: Drafts = stage ? { ...drafts } : {}
    if (stage && sql !== undefined) next[stage] = sql
    else if (stage) delete next[stage]
    setDrafts(next)
    if (!key) return
    try {
      if (Object.keys(next).length) sessionStorage.setItem(key, JSON.stringify(next))
      else sessionStorage.removeItem(key)
      setLocal(true)
    } catch {
      setLocal(false)
    }
  }
  return { drafts, updateDrafts, local }
}
