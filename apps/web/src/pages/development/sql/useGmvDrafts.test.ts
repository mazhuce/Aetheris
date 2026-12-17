import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useGmvDrafts } from './useGmvDrafts'

describe('个人 SQL 草稿', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    sessionStorage.clear()
  })

  it('按账号和步骤恢复，保存一步只清除对应草稿，重练清空剩余草稿', () => {
    const first = renderHook(() => useGmvDrafts(1))
    act(() => first.result.current.updateDrafts('clean', 'SELECT order_id FROM gmv_raw'))
    act(() => first.result.current.updateDrafts('store', ''))
    first.unmount()
    const other = renderHook(() => useGmvDrafts(2))
    expect(other.result.current.drafts).toEqual({})
    const again = renderHook(() => useGmvDrafts(1))
    expect(again.result.current.drafts).toEqual({ clean: 'SELECT order_id FROM gmv_raw', store: '' })
    act(() => again.result.current.updateDrafts('clean'))
    expect(renderHook(() => useGmvDrafts(1)).result.current.drafts).toEqual({ store: '' })
    act(() => again.result.current.updateDrafts())
    expect(sessionStorage.length).toBe(0)
  })

  it('浏览器不允许写草稿时保留当前输入并提示', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
    const { result } = renderHook(() => useGmvDrafts(7))
    act(() => result.current.updateDrafts('daily', 'SELECT * FROM gmv_store'))
    expect(result.current.local).toBe(false)
    expect(result.current.drafts.daily).toBe('SELECT * FROM gmv_store')
  })

  it('同一账号切换或重练进阶场景时保留基础日报草稿', () => {
    const basic = renderHook(() => useGmvDrafts(9))
    act(() => basic.result.current.updateDrafts('clean', 'SELECT order_id FROM gmv_raw'))
    const multi = renderHook(() => useGmvDrafts(9, 'multi-day'))
    expect(multi.result.current.drafts).toEqual({})
    act(() => multi.result.current.updateDrafts('clean', 'SELECT event_id FROM gmv_raw'))
    expect(renderHook(() => useGmvDrafts(9, 'multi-day')).result.current.drafts.clean).toContain('event_id')
    act(() => multi.result.current.updateDrafts())
    expect(renderHook(() => useGmvDrafts(9)).result.current.drafts.clean).toContain('order_id')
  })
})
