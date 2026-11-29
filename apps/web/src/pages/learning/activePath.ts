import { getAuthSnapshot } from '@/auth/authState'

function storageKey(): string {
  const session = getAuthSnapshot()
  const base = 'aetheris.learning.activePath'
  return session.status === 'authenticated' ? `${base}.${session.user.username}` : base
}

export function readActivePath(): string {
  try {
    return localStorage.getItem(storageKey()) ?? ''
  } catch {
    return ''
  }
}

export function saveActivePath(code: string): void {
  try {
    localStorage.setItem(storageKey(), code)
  } catch {
    // 禁用本地存储时，本次会话内仍可切换路径。
  }
}
