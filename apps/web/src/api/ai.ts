import http from './http'

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

export interface ChatResult {
  role: string
  content: string
  model?: string
  conversationId?: number
}

export interface ChatConversation {
  id: number
  ownerUsername?: string
  title: string
  createdAt?: string
  updatedAt?: string
}

export function listConversations(): Promise<ChatConversation[]> {
  return http.get<ChatConversation[]>('/api/ai/conversations').then((res) => res.data)
}

export function createConversation(): Promise<ChatConversation> {
  return http.post<ChatConversation>('/api/ai/conversations').then((res) => res.data)
}

export function deleteConversation(id: number): Promise<void> {
  return http.delete(`/api/ai/conversations/${id}`).then(() => undefined)
}

export function listMessages(conversationId: number): Promise<ChatMessage[]> {
  return http.get<ChatMessage[]>(`/api/ai/conversations/${conversationId}/messages`).then((res) => res.data)
}

export interface ChatSendOptions {
  /** 固定「平台服务专家」人格；后端使用专用系统提示。 */
  expert?: boolean
  interview?: boolean
  /** 当前页面/任务上下文，最多 600 字符，由后端附加到系统提示。 */
  context?: string
  /** 用户主动选中的个人资料，仅随当前一轮的用户输入发送。 */
  studyMaterial?: string
}

export function sendChat(
  conversationId: number,
  messages: ChatMessage[],
  dataMode = false,
  options?: ChatSendOptions
): Promise<ChatResult> {
  // 数据模式下 AI 需多轮调用工具（检索表 → 看结构 → 执行查询），
  // 耗时明显高于普通对话，因此单独放宽超时。
  return http
    .post<ChatResult>(
      '/api/ai/chat',
      {
        conversationId,
        messages,
        dataMode,
        mode: options?.interview ? 'interview' : options?.expert ? 'expert' : undefined,
        context: options?.context,
        studyMaterial: options?.studyMaterial
      },
      { timeout: dataMode ? 300000 : 70000 }
    )
    .then((res) => res.data)
}

export function askChatBi(question: string, signal?: AbortSignal): Promise<ChatResult> {
  // 模型需要检索表结构并执行查询，超时与 dataMode 对话一致。
  return http
    .post<ChatResult>('/api/ai/chatbi', { question }, { timeout: 300000, signal })
    .then((res) => res.data)
}
