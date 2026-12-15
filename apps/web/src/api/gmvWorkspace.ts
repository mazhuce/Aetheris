import http from './http'

export type GmvStage = 'clean' | 'store' | 'daily'
export interface GmvTable {
  columns: string[]
  rows: (string | null)[][]
  truncated: boolean
}
export interface GmvArtifact {
  revision: number
  sql: string
  stale: boolean
  at: string
  result: GmvTable
}
export interface GmvWorkspace {
  revision: number
  dt: string
  late: boolean
  raw: GmvTable
  stages: Partial<Record<GmvStage, GmvArtifact>>
  firstIssue?: { orders: GmvTable; daily: GmvTable; at: string }
  published?: GmvArtifact
  run?: {
    stage: GmvStage
    passed: boolean
    message: string
    result?: GmvTable
    durationMs?: number
  }
}

export type GmvCommand = { revision: number } & (
  | { action: 'preview' | 'save'; stage: GmvStage; sql: string }
  | { action: 'publish' | 'late' | 'replay' }
)

// 身份由服务端会话决定，学员不能在浏览器里指定连接或 schema。
const path = '/api/learning/projects/proj-gmv/workspace'
export const readGmvWorkspace = (signal?: AbortSignal) =>
  http.get<GmvWorkspace>(path, { signal }).then(({ data }) => data)

export const runGmvCommand = (command: GmvCommand) =>
  http.post<GmvWorkspace>(path, command, { timeout: 70000 }).then(({ data }) => data)
