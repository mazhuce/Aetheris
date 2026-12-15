import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '@/api/ai'
import * as learning from '@/api/learning'
import * as personal from '@/api/personalNotes'
import { checkInterviewSpeech } from '@/api/interviewSpeech'
import * as recording from '@/hooks/useInterviewRecording'
import ExpertDrawer, { InterviewRoom } from './ExpertDrawer'

vi.mock('@/api/ai', () => ({ createConversation: vi.fn(), sendChat: vi.fn() }))
vi.mock('@/api/learning', () => ({ getLab: vi.fn(), trackLearningEvent: vi.fn() }))
vi.mock('@/api/personalNotes', () => ({ listPersonalNotes: vi.fn() }))
const teacherVoice = vi.hoisted(() => ({
  speak: vi.fn(), stop: vi.fn(), playSample: vi.fn(async () => undefined), playSpeech: vi.fn(async () => undefined),
  playing: false, preparing: false, mouth: 0, issue: ''
}))
vi.mock('@/api/interviewSpeech', () => ({ checkInterviewSpeech: vi.fn(async () => false) }))
vi.mock('@/hooks/useTeacherVoice', () => ({ useTeacherVoice: () => teacherVoice }))

function page() {
  return render(
    <MemoryRouter initialEntries={['/learning/labs/l1-sales']}>
      <ExpertDrawer open onClose={() => undefined} />
    </MemoryRouter>
  )
}

const placeholder = '问 SQL、数仓分层、报错或学习路径…'

describe('data expert drawer', () => {
  beforeEach(() => vi.clearAllMocks())

  it('reconnects the interview robot without losing the current answer or starting the microphone', async () => {
    const start = vi.fn()
    const capture = vi.spyOn(recording, 'useInterviewRecording').mockReturnValue({
      supported: true, status: 'idle', issue: undefined, start, stop: vi.fn(), cancel: vi.fn()
    })
    vi.mocked(checkInterviewSpeech).mockRejectedValueOnce(new Error('503')).mockResolvedValueOnce(true)
    try {
      render(<MemoryRouter initialEntries={['/learning/interview']}><InterviewRoom /></MemoryRouter>)
      expect(screen.getByRole('img', { name: '机器人' })).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: '开始面试' }))
      const answer = screen.getByRole('textbox', { name: '面试回答' })
      fireEvent.change(answer, { target: { value: '先比较时间范围' } })
      const retry = await screen.findByRole('button', { name: '重试连接' })
      expect(screen.getByRole('button', { name: /语音作答/ })).toBeDisabled()
      fireEvent.click(retry)
      await waitFor(() => expect(screen.getByRole('button', { name: /语音作答/ })).toBeEnabled())
      expect(screen.getByRole('textbox', { name: '面试回答' })).toHaveValue('先比较时间范围')
      expect(start).not.toHaveBeenCalled()
      expect(api.sendChat).not.toHaveBeenCalled()
    } finally {
      capture.mockRestore()
    }
  })

  it('plays a question only after a gesture and sends the student answer for real feedback', async () => {
    vi.mocked(api.createConversation).mockResolvedValue({ id: 12, title: '面试练习' })
    vi.mocked(api.sendChat).mockResolvedValue({ role: 'assistant', content: '你提到的筛选条件值得先核对，也应检查关联粒度。' })
    page()
    expect(teacherVoice.playSample).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '练一道面试题' }))
    expect(teacherVoice.playSample).toHaveBeenCalledTimes(1)
    expect(screen.getByText('如果一份报表的结果和预期不同，你会先检查什么？')).toBeInTheDocument()
    fireEvent.change(screen.getByPlaceholderText('输入面试回答…'), { target: { value: '我会先检查时间筛选条件' } })
    fireEvent.click(screen.getByRole('button', { name: '提交回答' }))
    expect(await screen.findByText('你提到的筛选条件值得先核对，也应检查关联粒度。')).toBeInTheDocument()
    expect(api.sendChat).toHaveBeenCalledWith(12, expect.arrayContaining([{ role: 'user', content: '我会先检查时间筛选条件' }]), false,
      expect.objectContaining({ context: expect.stringContaining('当前面试练习题：如果一份报表的结果和预期不同') }))
    expect(screen.getByRole('img', { name: '机器人' })).toHaveAttribute('data-mood', 'encouraging')
    expect(teacherVoice.speak).not.toHaveBeenCalled()
  })

  it('keeps the same conversation without automatically reading a late reply after closing and reopening', async () => {
    let resolve!: (value: api.ChatResult) => void
    vi.mocked(api.createConversation).mockResolvedValue({ id: 13, title: '对话' })
    vi.mocked(api.sendChat).mockReturnValue(new Promise<api.ChatResult>((done) => { resolve = done }))
    const view = page()
    fireEvent.click(screen.getByRole('switch', { name: '朗读回复' }))
    fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value: '等待中的问题' } })
    fireEvent.click(screen.getByRole('button', { name: /发\s*送/ }))
    await waitFor(() => expect(api.sendChat).toHaveBeenCalledTimes(1))
    view.rerender(<MemoryRouter initialEntries={['/learning/labs/l1-sales']}><ExpertDrawer open={false} onClose={() => undefined} /></MemoryRouter>)
    view.rerender(<MemoryRouter initialEntries={['/learning/labs/l1-sales']}><ExpertDrawer open onClose={() => undefined} /></MemoryRouter>)
    await act(async () => resolve({ role: 'assistant', content: '本次问题的回复' }))
    expect(await screen.findByText('本次问题的回复')).toBeInTheDocument()
    expect(teacherVoice.stop).toHaveBeenCalled()
    expect(teacherVoice.speak).not.toHaveBeenCalled()
  })

  it('uses only the selected personal memory for an interview and keeps ordinary consultation separate', async () => {
    vi.mocked(personal.listPersonalNotes).mockResolvedValue({ items: [
      { id: 10, kind: 'memory', title: '订单对账', content: '我核对了重复订单的来源。', updatedAt: '2026-11-25T09:00:00Z' },
      { id: 11, kind: 'knowledge', title: '聚合笔记', content: '未选择的笔记。', updatedAt: '2026-11-25T09:00:00Z' }
    ] })
    vi.mocked(api.createConversation).mockResolvedValueOnce({ id: 20, title: '面试' }).mockResolvedValueOnce({ id: 21, title: '咨询' })
    vi.mocked(api.sendChat).mockResolvedValue({ role: 'assistant', content: '请说明怎么复核。' })
    page()
    fireEvent.click(screen.getByRole('button', { name: '知识库' }))
    const memory = await screen.findByText('订单对账')
    fireEvent.click(memory)
    fireEvent.click(within(memory.closest('details')!).getByRole('button', { name: '用这条练习' }))
    expect(screen.getByText(/请讲讲「订单对账」/)).toBeInTheDocument()
    expect(api.sendChat).not.toHaveBeenCalled()
    fireEvent.change(screen.getByPlaceholderText('输入面试回答…'), { target: { value: '我用订单号核对' } })
    fireEvent.click(screen.getByRole('button', { name: '提交回答' }))
    expect(await screen.findByText('请说明怎么复核。')).toBeInTheDocument()
    expect(api.sendChat).toHaveBeenLastCalledWith(20, [{ role: 'user', content: '我用订单号核对' }], false,
      expect.objectContaining({ studyMaterial: '个人记忆\n订单对账\n我核对了重复订单的来源。' }))

    fireEvent.click(screen.getByRole('button', { name: '结束练习' }))
    fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value: '如何做聚合' } })
    fireEvent.click(screen.getByRole('button', { name: /发\s*送/ }))
    await waitFor(() => expect(api.sendChat).toHaveBeenLastCalledWith(21, [{ role: 'user', content: '如何做聚合' }], false,
      { expert: true, context: expect.any(String) }))
  })

  it('sends expert mode with learning context and renders the reply', async () => {
    vi.mocked(api.createConversation).mockResolvedValue({ id: 5, title: '新对话' })
    vi.mocked(api.sendChat).mockResolvedValue({ role: 'assistant', content: '先检查分区条件。' })
    vi.mocked(learning.getLab).mockResolvedValue({
      code: 'l1-sales', title: '销售查询', level: 'L1', difficulty: 'easy', taskType: 'SQL',
      steps: [], tableRefs: [], passScore: 60, estimatedMinutes: 15, version: 1, rubric: [],
      sandboxActive: false, passed: false, lastStatus: 'graded', objective: '只输出有效订单的金额'
    })
    page()

    fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value: '这条 SQL 为什么慢' } })
    fireEvent.click(screen.getByRole('button', { name: /发\s*送/ }))

    expect(await screen.findByText('先检查分区条件。')).toBeInTheDocument()
    expect(api.sendChat).toHaveBeenCalledWith(
      5,
      expect.any(Array),
      false,
      { expert: true, context: expect.stringContaining('任务验收标准：只输出有效订单的金额') }
    )
    expect(learning.trackLearningEvent).toHaveBeenCalledWith('expert_question_asked', expect.any(Object))
  })

  it('shows an offline hint without faking a model answer when the model is unavailable', async () => {
    vi.mocked(api.createConversation).mockResolvedValue({ id: 6, title: '新对话' })
    vi.mocked(api.sendChat).mockRejectedValue({ response: { status: 503 } })
    page()

    fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value: '数仓分层怎么选' } })
    fireEvent.click(screen.getByRole('button', { name: /发\s*送/ }))

    expect(await screen.findByText('离线提示（非模型回答）')).toBeInTheDocument()
    expect(learning.trackLearningEvent).toHaveBeenCalledWith('expert_fallback_used', expect.any(Object))
    expect(screen.getByText(/模型服务未配置密钥或暂不可用/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /重\s*试/ })).toBeInTheDocument()
    await waitFor(() => expect(api.sendChat).toHaveBeenCalledTimes(1))

    vi.mocked(api.sendChat).mockResolvedValue({ role: 'assistant', content: '重试成功后的回答' })
    fireEvent.click(screen.getByRole('button', { name: /重\s*试/ }))
    expect(await screen.findByText('重试成功后的回答')).toBeInTheDocument()
    await waitFor(() => expect(api.sendChat).toHaveBeenCalledTimes(2))
  })
  it('surfaces the model balance warning instead of a generic outage', async () => {
    vi.mocked(api.createConversation).mockResolvedValue({ id: 8, title: '新对话' })
    vi.mocked(api.sendChat).mockRejectedValue({
      response: { status: 503, data: { content: '模型账户余额不足，请充值后重试' } }
    })
    page()

    fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value: '现在还能用吗' } })
    fireEvent.click(screen.getByRole('button', { name: /发\s*送/ }))

    expect(await screen.findByText(/模型账户余额不足/)).toBeInTheDocument()
    expect(screen.queryByText(/模型服务未配置密钥或暂不可用/)).not.toBeInTheDocument()
  })
  it('locks duplicate submissions while the expert request is in flight', async () => {
    let resolve!: (value: api.ChatResult) => void
    vi.mocked(api.createConversation).mockResolvedValue({ id: 7, title: '新对话' })
    vi.mocked(api.sendChat).mockReturnValue(new Promise<api.ChatResult>((done) => { resolve = done }))
    vi.mocked(learning.getLab).mockRejectedValue(new Error('not a lab page'))
    page()

    fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value: '重复提问' } })
    const send = screen.getByRole('button', { name: /发\s*送/ })
    fireEvent.click(send)
    fireEvent.click(send)
    await waitFor(() => expect(api.sendChat).toHaveBeenCalledTimes(1))

    await act(async () => resolve({ role: 'assistant', content: '一次回答' }))
    expect(await screen.findByText('一次回答')).toBeInTheDocument()
  })
})
