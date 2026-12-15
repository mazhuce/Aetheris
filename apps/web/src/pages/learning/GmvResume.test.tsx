import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import GmvResume from './GmvResume'
import type { GmvEvidence } from './gmvEvidence'

const report: GmvEvidence = {
  revision: 10, dt: '2026-08-01', at: '2026-08-02T09:00:00Z', late: true,
  orderCount: 8, storeCount: 3, amount: '184.50',
  firstBatch: ['旧日报 195.50 元，首版 172.50 元，相差 23.00 元。', '订单 private-order · 门店 private-store'],
  correction: ['首版 172.50 元 → 更正后 184.50 元，增加 12.00 元。', '订单 corrected-order · 门店 corrected-store']
}

const writeText = vi.fn()
const createObjectUrl = vi.fn()
const browserClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')

function button(name: string) {
  return screen.getByRole('button', { name })
}

function preview() {
  return (screen.getByRole('textbox', { name: '简历内容' }) as HTMLTextAreaElement).value
}

function readBlob(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsText(blob)
  })
}

describe('成交日报简历整理', () => {
  beforeEach(() => {
    writeText.mockReset().mockResolvedValue(undefined)
    createObjectUrl.mockReset().mockReturnValue('blob:gmv-resume')
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    vi.stubGlobal('URL', class extends URL {
      static createObjectURL = createObjectUrl
      static revokeObjectURL = vi.fn()
    })
  })

  afterEach(() => {
    if (browserClipboard) Object.defineProperty(navigator, 'clipboard', browserClipboard)
    else Reflect.deleteProperty(navigator, 'clipboard')
    vi.unstubAllGlobals()
  })

  it('默认折叠，提供简历和口述稿，只使用经核验的汇总事实', () => {
    render(<GmvResume evidence={report} verify={vi.fn()} />)
    expect(button('整理简历')).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('textbox', { name: '简历内容' })).toBeNull()
    fireEvent.click(button('整理简历'))

    const short = preview()
    expect(short).toContain('数据开发模拟项目')
    expect(short).toContain('3 家门店、8 笔订单，成交额 184.50 元')
    expect(short).toContain(report.firstBatch[0])
    expect(short).toContain(report.correction[0])
    expect(short).not.toMatch(/private-order|private-store|corrected-order|corrected-store/)

    fireEvent.click(button('面试口述稿'))
    expect(button('面试口述稿')).toHaveAttribute('aria-pressed', 'true')
    expect(preview()).toContain('我用模拟订单做了一份成交日报')
    expect(preview()).toContain(report.correction[0])
    expect(preview()).not.toEqual(short)
  })

  it('证据未通过时不导出，复制和下载均独立验证当前版本', async () => {
    const verify = vi.fn<() => Promise<boolean>>().mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true).mockResolvedValueOnce(true)
    let downloadName = ''
    const clicks = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloadName = this.download
    })
    render(<GmvResume evidence={{ ...report, firstBatch: [], correction: [] }} verify={verify} />)
    fireEvent.click(button('整理简历'))
    const text = preview()
    expect(text).not.toMatch(/旧日报|首版|更正|重算/)

    fireEvent.click(button('下载 TXT'))
    await waitFor(() => expect(button('下载 TXT')).toBeEnabled())
    expect(verify).toHaveBeenCalledTimes(1)
    expect(createObjectUrl).not.toHaveBeenCalled()
    expect(clicks).not.toHaveBeenCalled()
    expect(writeText).not.toHaveBeenCalled()

    fireEvent.click(button('复制文本'))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(text))
    expect(verify).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('status')).toHaveTextContent('已复制')

    fireEvent.click(button('下载 TXT'))
    await waitFor(() => expect(clicks).toHaveBeenCalledTimes(1))
    expect(verify).toHaveBeenCalledTimes(3)
    const blob = createObjectUrl.mock.calls[0][0] as Blob
    expect(blob.type).toBe('text/plain;charset=utf-8')
    expect(await readBlob(blob)).toBe(text)
    expect(downloadName).toBe('成交日报项目简历.txt')
  })

  it('版本在异步核验期间变化时，忽略迟到的复制许可', async () => {
    let confirm!: (allowed: boolean) => void
    const verify = vi.fn(() => new Promise<boolean>((resolve) => { confirm = resolve }))
    const { rerender } = render(<GmvResume evidence={report} verify={verify} />)
    fireEvent.click(button('整理简历'))
    fireEvent.click(button('复制文本'))
    await waitFor(() => expect(verify).toHaveBeenCalledTimes(1))
    expect(writeText).not.toHaveBeenCalled()
    expect(button('下载 TXT')).toBeDisabled()

    rerender(<GmvResume evidence={{ ...report, revision: 11 }} verify={verify} />)
    await act(async () => { confirm(true) })
    expect(writeText).not.toHaveBeenCalled()
    expect(button('整理简历')).toHaveAttribute('aria-expanded', 'false')
  })
})
