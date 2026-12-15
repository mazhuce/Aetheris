import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Alert, App, Button, Drawer, Input, Radio, Space, Switch, Typography } from 'antd'
import { AudioOutlined, SendOutlined, SoundOutlined } from '@ant-design/icons'
import { Link, useLocation } from 'react-router-dom'
import { usePageNavigate } from '@/hooks/usePageNavigate'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { createConversation, sendChat, type ChatMessage } from '@/api/ai'
import { checkInterviewSpeech } from '@/api/interviewSpeech'
import { getLab, trackLearningEvent } from '@/api/learning'
import { getPersonalNote } from '@/api/personalNotes'
import { captureSession, isCurrentSession } from '@/auth/authState'
import VirtualTeacher from '@/components/VirtualTeacher'
import { useTeacherVoice } from '@/hooks/useTeacherVoice'
import { useInterviewRecording } from '@/hooks/useInterviewRecording'
import { useAuthSession } from '@/hooks/useAuthSession'
import { useNavigation } from '@/contexts/NavigationContext'
import { readActivePath } from '@/pages/learning/activePath'
import TeacherLibrary from './TeacherLibrary'
import { LESSON_PRACTICES, practiceFromNote, type TeacherPractice } from './teacherPractice'
import '@/styles/expert-teacher.css'

interface ExpertDrawerProps {
  open: boolean
  onClose: () => void
}

const EXAMPLES = [
  '这条 SQL 为什么执行很慢？',
  '血缘分析该从哪张表开始查？',
  '任务延迟告警了，先看哪几个指标？',
  '注册转化率的口径怎么定？'
]

function contextOf(pathname: string): string {
  const lab = pathname.match(/^\/learning\/labs\/([^/]+)/)?.[1]
  if (lab) return `当前页面：学习任务 ${lab}（${pathname}）`
  const project = pathname.match(/^\/learning\/projects\/([^/]+)/)?.[1]
  if (project) return `当前页面：学习项目 ${project}（${pathname}）`
  if (pathname.startsWith('/learning')) return '当前页面：学习中心'
  return `当前页面：${pathname}`
}

async function describeLesson(code: string, includeProgress = false): Promise<string> {
  try {
    const lab = await getLab(code)
    const parts = []
    if (lab.objective) parts.push(`任务验收标准：${lab.objective}`)
    if (includeProgress) {
      if (lab.lastStatus && lab.lastStatus !== 'passed') parts.push(`最近一次提交状态：${lab.lastStatus}`)
      if (typeof lab.bestScore === 'number') parts.push(`当前最佳得分：${lab.bestScore}`)
    } else if (lab.knowledge?.length) {
      parts.push(`课程知识：${lab.knowledge.map(({ title, detail }) => `${title}：${detail}`).join('\n')}`)
    }
    return parts.join('\n')
  } catch {
    return ''
  }
}

async function buildContext(pathname: string, practice: TeacherPractice | null): Promise<string> {
  if (practice) {
    const opening = `当前面试练习题：${practice.question}`
    if ('note' in practice) return `${opening}\n根据候选人选中的资料展开。`.slice(0, 600)
    return `${opening}\n岗位方向：${practice.area}\n${await describeLesson(practice.labCode)}`.slice(0, 600)
  }
  const code = pathname.match(/^\/learning\/labs\/([^/]+)/)?.[1]
  const activePath = readActivePath()
  const pathHint = activePath && pathname.startsWith('/learning') ? `\n当前学习路径：${activePath}` : ''
  const lesson = code ? `\n${await describeLesson(code, true)}` : ''
  return `${contextOf(pathname)}${pathHint}${lesson}`.slice(0, 600)
}

export default function ExpertDrawer(props: ExpertDrawerProps) {
  const session = useAuthSession()
  return <ExpertDrawerContent key={session.generation} {...props} />
}

export function InterviewRoom() {
  const session = useAuthSession()
  return <ExpertDrawerContent key={session.generation} open onClose={() => undefined} standalone />
}

function ExpertDrawerContent({ open, onClose, standalone = false }: ExpertDrawerProps & { standalone?: boolean }) {
  const { pathname, search } = useLocation()
  const navigate = usePageNavigate()
  const { message } = App.useApp()
  const { workspace, items } = useNavigation(pathname)
  const [consultation, setConsultation] = useState<ChatMessage[]>([])
  const [answers, setAnswers] = useState<ChatMessage[]>([])
  const conversationId = useRef<number | null>(null)
  const interviewId = useRef<number | null>(null)
  const sendingRef = useRef(false)
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState('')
  const [sending, setSending] = useState(false)
  const [dataMode, setDataMode] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [practice, setPractice] = useState<TeacherPractice | null>(null)
  const [finished, setFinished] = useState(false)
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [voiceEnabled, setVoiceEnabled] = useState(standalone)
  const voiceEnabledRef = useRef(standalone)
  const [speechAvailable, setSpeechAvailable] = useState<boolean | null>(null)
  const [speechAttempt, setSpeechAttempt] = useState(0)
  const [noteOption, setNoteOption] = useState<TeacherPractice | null>(null)
  const [presetMissing, setPresetMissing] = useState(false)
  const query = new URLSearchParams(search)
  const noteId = Number(query.get('note'))
  const linkedNoteId = standalone && Number.isSafeInteger(noteId) && noteId > 0 ? noteId : 0
  const courseOption = LESSON_PRACTICES.find((lesson) => lesson.labCode === query.get('lesson')) ?? LESSON_PRACTICES[0]
  const [chosen, setChosen] = useState(linkedNoteId ? 'note' : courseOption.labCode)
  const voice = useTeacherVoice(open)
  const recording = useInterviewRecording(open && !!practice && !finished && !libraryOpen)
  const cancelRecording = recording.cancel
  const { stop } = voice
  const playbackRevision = useRef(0)
  const mounted = useRef(false)
  const transcript = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useLayoutEffect(() => {
    playbackRevision.current += 1
    stop()
    cancelRecording()
  }, [open, pathname, stop, cancelRecording])

  useEffect(() => {
    if (!open) return
    const request = new AbortController()
    setSpeechAvailable(null)
    checkInterviewSpeech(request.signal)
      .then((available) => { if (!request.signal.aborted) setSpeechAvailable(available) })
      .catch(() => { if (!request.signal.aborted) setSpeechAvailable(false) })
    return () => request.abort()
  }, [open, speechAttempt])

  useEffect(() => {
    setNoteOption(null)
    setPresetMissing(false)
    setChosen(linkedNoteId ? 'note' : courseOption.labCode)
    if (!linkedNoteId) return
    const request = new AbortController()
    getPersonalNote(linkedNoteId, request.signal)
      .then((note) => { if (!request.signal.aborted) setNoteOption(practiceFromNote(note)) })
      .catch(() => {
        if (!request.signal.aborted) {
          setPresetMissing(true)
          setChosen(courseOption.labCode)
        }
      })
    return () => request.abort()
  }, [linkedNoteId, courseOption.labCode])

  const messages = practice ? answers : consultation
  const setMessages = practice ? setAnswers : setConsultation
  const input = practice ? answer : question
  const setInput = practice ? setAnswer : setQuestion
  const lastMessage = messages.at(-1)
  const feedback = practice && lastMessage?.role === 'assistant' ? lastMessage.content : undefined
  const capturing = recording.status !== 'idle'
  const mood = sending || recording.status === 'transcribing' ? 'thinking' : feedback && !capturing ? 'encouraging' : 'attentive'
  const selected = chosen === 'note' ? noteOption : LESSON_PRACTICES.find((lesson) => lesson.labCode === chosen)
  const canUseData = workspace === 'platform' && items.some((item) => item.key === 'governance-metadata')

  useLayoutEffect(() => {
    const log = transcript.current
    if (log) log.scrollTop = log.scrollHeight
  }, [messages.length, sending])

  const stopPlayback = () => {
    playbackRevision.current += 1
    stop()
  }

  const close = () => {
    stopPlayback()
    cancelRecording()
    onClose()
  }

  const reportPlaybackFailure = () => {
    if (mounted.current) message.error('播报失败，请重听或查看文字。')
  }

  const dispatch = async (next: ChatMessage[]) => {
    const last = next.at(-1)
    if (!last || last.role !== 'user' || sendingRef.current) return
    sendingRef.current = true
    setSending(true)
    setFailure(null)
    const auth = captureSession()
    const current = () => mounted.current && isCurrentSession(auth)
    const audioRevision = playbackRevision.current
    const thread = practice ? interviewId : conversationId
    const labCode = practice && 'labCode' in practice ? practice.labCode : pathname.match(/^\/learning\/labs\/([^/]+)/)?.[1]
    trackLearningEvent('expert_question_asked', { labCode })
    try {
      let id = thread.current
      if (id === null) {
        const conversation = await createConversation()
        if (!current()) return
        id = conversation.id
        thread.current = id
      }
      const context = await buildContext(pathname, practice)
      if (!current()) return
      const note = practice && 'note' in practice ? practice.note : null
      const studyMaterial = note ? `${note.kind === 'memory' ? '个人记忆' : '知识笔记'}\n${note.title}\n${note.content}` : null
      const reply = await sendChat(id, [last], !practice && canUseData && dataMode, {
        ...(practice ? { interview: true } : { expert: true }), context, ...(studyMaterial ? { studyMaterial } : {})
      })
      if (!current()) return
      setMessages([...next, { role: 'assistant', content: reply.content }])
      if (voiceEnabledRef.current && audioRevision === playbackRevision.current) {
        if (!practice && speechAvailable === false) voice.speak(reply.content)
        else voice.playSpeech(reply.content, practice ? 'feedback' : 'neutral')?.catch(reportPlaybackFailure)
      }
    } catch (error) {
      if (!current()) return
      const response = (error as { response?: { status?: number; data?: { content?: unknown } } })?.response
      const status = response?.status
      const serverMessage = typeof response?.data?.content === 'string' ? response.data.content : ''
      setFailure(
        status === 429
          ? '请求过于频繁，请稍后再试。'
          : status === 503
            ? (serverMessage.includes('余额') ? serverMessage : '模型服务未配置密钥或暂不可用。')
            : '专家服务暂时不可用，请稍后重试。'
      )
      trackLearningEvent('expert_fallback_used', {
        labCode,
        payload: JSON.stringify({ status: status ?? 0 })
      })
    } finally {
      if (current()) {
        sendingRef.current = false
        setSending(false)
      }
    }
  }

  const submitMessages = (next: ChatMessage[]) => {
    dispatch(next).catch(() => {
      if (mounted.current) setFailure('发送失败，请重试。')
    })
  }

  const ask = (text?: string) => {
    const content = (text ?? input).trim()
    if (!content || sendingRef.current || capturing || finished) return
    stopPlayback()
    const next: ChatMessage[] = [...messages, { role: 'user', content }]
    setMessages(next)
    setInput('')
    submitMessages(next)
  }

  const playQuestion = (selected: TeacherPractice) => {
    const playback = 'recorded' in selected && selected.recorded
      ? voice.playSample() : voice.playSpeech(selected.question, 'question')
    playback?.catch(reportPlaybackFailure)
  }

  const startPractice = (selected: TeacherPractice) => {
    if (sendingRef.current) return
    stopPlayback()
    cancelRecording()
    setLibraryOpen(false)
    interviewId.current = null
    setAnswers([])
    setAnswer('')
    setFailure(null)
    setPractice(selected)
    setFinished(false)
    if (!standalone || voiceEnabled) playQuestion(selected)
  }

  const endPractice = () => {
    stopPlayback()
    cancelRecording()
    if (standalone && answers.length > 0) setFinished(true)
    else setPractice(null)
    setFailure(null)
  }

  const leaveTo = (path: string) => {
    close()
    navigate(path)
  }

  const status = finished ? '练习已结束'
    : recording.status === 'recording' ? '正在听你回答'
      : recording.status === 'transcribing' ? '正在转写'
        : sending ? '正在思考' : voice.playing ? '正在说话'
          : voice.preparing ? '准备播报' : practice && !libraryOpen ? '等你回答' : '等待开始'
  const body = (
    <div className={standalone ? 'interview-room' : 'expert-drawer-body'}>
      {standalone ? (
        <div className="interview-video" aria-label="模拟面试机器人">
          <VirtualTeacher mood={mood} mouth={voice.mouth} active={!finished} />
          <div className="interview-video-role">AI 面试官</div>
          <div className="interview-video-caption">
            <span role="status" data-speaking={voice.playing || recording.status === 'recording'}>{status}</span>
          </div>
        </div>
      ) : (
        <section className="expert-teacher-header" aria-label="学习与面试陪练">
          <div className="expert-teacher-icon"><VirtualTeacher mood={mood} mouth={voice.mouth} active={open} /></div>
          <div className="expert-teacher-copy">
            <span role="status">{practice || sending || voice.playing || voice.preparing ? status : '学习与面试陪练'}</span>
            <Space wrap size={6}>
              <Button size="small" aria-pressed={libraryOpen} onClick={() => {
                stopPlayback()
                cancelRecording()
                setLibraryOpen((value) => !value)
              }}>{libraryOpen ? '返回对话' : '知识库'}</Button>
              {!libraryOpen && !practice && <Button size="small" disabled={sending} onClick={() => startPractice(LESSON_PRACTICES[0])}>练一道面试题</Button>}
              {!libraryOpen && practice && <Button size="small" disabled={sending} onClick={endPractice}>结束练习</Button>}
              <Button size="small" type="link" onClick={() => leaveTo('/learning/interview')}>打开模拟面试</Button>
            </Space>
          </div>
        </section>
      )}
      <div className={standalone ? 'interview-session-panel' : 'expert-drawer-panel'}>
        {standalone && !practice ? (
          <section className="interview-setup" aria-label="练习方向">
            <h2>选择练习方向</h2>
            <Radio.Group
              className="interview-topics"
              value={chosen}
              onChange={(event) => setChosen(event.target.value)}
              options={[
                ...(noteOption && 'note' in noteOption ? [{ value: 'note', label: noteOption.note.title }] : []),
                ...LESSON_PRACTICES.map((lesson) => ({ value: lesson.labCode, label: lesson.area }))
              ]}
            />
            {linkedNoteId > 0 && !noteOption && !presetMissing && <span role="status">正在读取选中的资料…</span>}
            {presetMissing && <Alert type="warning" message="选中的资料无法读取，可以选择课程题。" showIcon />}
            {selected && (
              <div className="interview-topic-source">
                <span>{'note' in selected ? '个人资料' : '课程题源'}</span>
                {'note' in selected ? <strong>{selected.note.title}</strong>
                  : <Link to={`/learning/labs/${selected.labCode}`}>{selected.title}</Link>}
              </div>
            )}
            <div className="interview-start">
              <Button type="primary" disabled={!selected} onClick={() => selected && startPractice(selected)}>开始面试</Button>
              <Link to="/learning/knowledge">从个人知识库选题</Link>
            </div>
          </section>
        ) : libraryOpen ? <TeacherLibrary onPractice={startPractice} onNoteChange={(noteId) => {
          if (practice && 'note' in practice && practice.note.id === noteId) endPractice()
        }} onOpenLesson={close} practiceDisabled={sending} /> : <>
        {standalone && practice && (
          <header className="interview-session-heading">
            <h2>{finished ? '本轮练习回顾' : '面试对话'}</h2>
            {finished
              ? <Button size="small" onClick={() => { setFinished(false); setPractice(null); setAnswers([]) }}>再练一轮</Button>
              : <Button size="small" disabled={sending} onClick={endPractice}>结束练习</Button>}
          </header>
        )}
        {voice.issue && <Typography.Text type="secondary" className="expert-voice-issue">{voice.issue}</Typography.Text>}
        {practice && (
          <section className="expert-interview-question" aria-label="面试练习题">
            <Typography.Text strong>{practice.question}</Typography.Text>
            <div className="expert-interview-actions">
              {'note' in practice
                ? <details className="expert-interview-source">
                    <summary>查看引用资料</summary>
                    <p>{practice.note.content}</p>
                  </details>
                : <Link to={`/learning/labs/${practice.labCode}`} onClick={close}>{practice.title}</Link>}
              <Space wrap size={6}>
                {voice.playing || voice.preparing
                  ? <Button size="small" onClick={stopPlayback}>停止播报</Button>
                  : <Button size="small" icon={<SoundOutlined />} disabled={sending || capturing} onClick={() => playQuestion(practice)}>重听开场问题</Button>}
                {feedback && !voice.playing && !voice.preparing && (
                  <Button size="small" disabled={capturing} onClick={() => {
                    voice.playSpeech(feedback, 'feedback')?.catch(reportPlaybackFailure)
                  }}>重听最新回复</Button>
                )}
              </Space>
            </div>
            {'note' in practice && <p>提交回答时，本条资料会用于 AI 点评。</p>}
          </section>
        )}
        {!practice && messages.length === 0 && (
          <div className="expert-drawer-intro">
            <Typography.Text type="secondary">可以这样问</Typography.Text>
            <Space wrap size={8}>
              {EXAMPLES.map((example) => (
                <Button key={example} size="small" onClick={() => ask(example)}>{example}</Button>
              ))}
            </Space>
          </div>
        )}

        <div className="expert-drawer-messages" aria-live="polite" ref={transcript}>
          {messages.map((message, index) => (
            <div key={index} className={`expert-message expert-message-${message.role}`}>
              <div className="expert-message-bubble">
                {message.role === 'assistant'
                  ? <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown>
                  : message.content}
              </div>
            </div>
          ))}
          {sending && (
            <div className="expert-message expert-message-assistant">
              <div className="expert-message-bubble">
                <Typography.Text type="secondary">正在结合学习上下文思考…</Typography.Text>
              </div>
            </div>
          )}
        </div>

        {failure && (
          <Alert
            className="expert-offline"
            type="warning"
            showIcon
            message="离线提示（非模型回答）"
            description={(
              <Space direction="vertical" size={6}>
                <span>{failure}</span>
                {!practice && <span>先核对 SQL 的分区条件、输出列和业务口径。</span>}
                <Space wrap size={8}>
                  {!practice && <Button size="small" onClick={() => leaveTo('/learning')}>查看岗位实训</Button>}
                  <Button size="small" disabled={sending} onClick={() => submitMessages(messages)}>重试</Button>
                </Space>
              </Space>
            )}
          />
        )}

        {!finished && <div className="expert-drawer-composer">
          <div className="expert-drawer-toolbar">
            <Space size={6}>
              <Switch size="small" checked={voiceEnabled} onChange={(enabled) => {
                voiceEnabledRef.current = enabled
                setVoiceEnabled(enabled)
                if (!enabled) stopPlayback()
              }} aria-label="朗读回复" />
              <Typography.Text type="secondary">朗读回复</Typography.Text>
              {!practice && (voice.playing || voice.preparing) && <Button size="small" onClick={stopPlayback}>停止</Button>}
            </Space>
            {!practice && canUseData && (
              <Space size={6}>
                <Switch size="small" checked={dataMode} onChange={setDataMode} aria-label="允许检索元数据" />
                <Typography.Text type="secondary">允许检索元数据</Typography.Text>
              </Space>
            )}
          </div>
          <Input.TextArea
            value={input}
            disabled={capturing}
            aria-label={practice ? '面试回答' : '向平台服务专家提问'}
            onChange={(event) => setInput(event.target.value)}
            autoSize={{ minRows: 2, maxRows: 5 }}
            maxLength={6000}
            placeholder={practice ? '输入面试回答…' : '问 SQL、数仓分层、报错或学习路径…'}
            onPressEnter={(event) => {
              if (event.shiftKey || event.nativeEvent.isComposing) return
              event.preventDefault()
              ask()
            }}
          />
          {practice && (recording.issue || speechAvailable !== true || !recording.supported) && (
            <Typography.Text type="secondary" role="status">
              {recording.issue ?? (!recording.supported ? '此浏览器无法录音，可用文字作答。'
                : speechAvailable === null ? '正在检查语音服务…' : '语音服务暂时不可用，仍可用文字作答。')}
              {recording.supported && speechAvailable === false && (
                <Button type="link" size="small" onClick={() => setSpeechAttempt((value) => value + 1)}>重试连接</Button>
              )}
            </Typography.Text>
          )}
          <div className="interview-answer-actions">
            {practice && recording.status === 'recording'
              ? <Button danger icon={<AudioOutlined />} onClick={recording.stop}>结束录音并转写</Button>
              : practice && (
                <Button icon={<AudioOutlined />} loading={capturing}
                  disabled={sending || speechAvailable !== true || !recording.supported}
                  onClick={() => {
                    stopPlayback()
                    recording.start((text) => setAnswer((previous) => `${previous.trim() ? previous.trim() + '\n' : ''}${text}`.slice(0, 6000)))
                      .catch(() => { if (mounted.current) message.error('录音失败，请重试或输入文字。') })
                  }}>
                  {recording.status === 'transcribing' ? '正在转写' : '语音作答'}
                </Button>
              )}
            <Button type="primary" icon={<SendOutlined aria-hidden="true" />} loading={sending} disabled={!input.trim() || capturing} onClick={() => ask()}>
              {practice ? '提交回答' : '发送'}
            </Button>
          </div>
        </div>}
        </>}
      </div>
    </div>
  )
  if (standalone) return body
  return (
    <Drawer title="平台服务专家" placement="right" width="min(440px, 100vw)" open={open} onClose={close} className="expert-drawer">
      {body}
    </Drawer>
  )
}
