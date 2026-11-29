import { useEffect, useState } from 'react'
import { Alert, Button, Form, Input, Popconfirm, Select, Space } from 'antd'
import { Link } from 'react-router-dom'
import {
  createPersonalNote, deletePersonalNote, listPersonalNotes, updatePersonalNote,
  type PersonalNote, type PersonalNoteInput
} from '@/api/personalNotes'
import { LESSON_PRACTICES, practiceFromNote, type TeacherPractice } from './teacherPractice'

interface TeacherLibraryProps {
  onPractice: (practice: TeacherPractice) => void
  onNoteChange: (id: number) => void
  onOpenLesson: () => void
  practiceDisabled: boolean
}

const NOTE_KINDS = [
  { value: 'knowledge' as const, label: '知识笔记' },
  { value: 'memory' as const, label: '个人记忆' }
]

export default function TeacherLibrary({ onPractice, onNoteChange, onOpenLesson, practiceDisabled }: TeacherLibraryProps) {
  const [notes, setNotes] = useState<PersonalNote[]>([])
  const [before, setBefore] = useState<number>()
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [revision, setRevision] = useState(0)
  const [editing, setEditing] = useState<'new' | PersonalNote | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    listPersonalNotes(undefined, controller.signal).then((page) => {
      if (controller.signal.aborted) return
      setNotes(page.items)
      setBefore(page.before)
    }).catch(() => {
      if (!controller.signal.aborted) setLoadError(true)
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [revision])

  const loadMore = async () => {
    setLoading(true)
    setError('')
    try {
      const page = await listPersonalNotes(before)
      setNotes((current) => [...current, ...page.items])
      setBefore(page.before)
    } catch {
      setError('后续资料未能加载，请重试。')
    } finally {
      setLoading(false)
    }
  }

  const edit = (note?: PersonalNote) => {
    setEditing(note ?? 'new')
    setError('')
  }

  const save = async (values: PersonalNoteInput) => {
    if (editing === null || saving) return
    const input = { kind: values.kind, title: values.title.trim(), content: values.content.trim() }
    setSaving(true)
    setError('')
    try {
      if (editing === 'new') {
        const created = await createPersonalNote(input)
        setNotes((current) => [created, ...current])
      } else {
        const updated = await updatePersonalNote(editing.id, input)
        setNotes((current) => current.map((note) => note.id === updated.id ? updated : note))
        onNoteChange(editing.id)
      }
      setEditing(null)
    } catch {
      setError('资料未能保存，请重试。')
    } finally {
      setSaving(false)
    }
  }

  const remove = async (id: number) => {
    setError('')
    try {
      await deletePersonalNote(id)
      setNotes((current) => current.filter((note) => note.id !== id))
      onNoteChange(id)
    } catch {
      setError('资料未能删除，请重试。')
    }
  }

  return (
    <div className="teacher-library">
      <section aria-labelledby="teacher-personal-notes">
        <div className="teacher-library-heading">
          <h3 id="teacher-personal-notes">我的资料</h3>
          {editing === null && <Button size="small" disabled={loading || practiceDisabled} onClick={() => edit()}>添加资料</Button>}
        </div>
        {error && <Alert type="warning" showIcon message={error} />}
        {loadError && (
          <Alert type="warning" showIcon message="个人资料暂时无法加载"
            action={<Button size="small" disabled={loading} onClick={() => {
              setLoadError(false)
              setLoading(true)
              setRevision((value) => value + 1)
            }}>重试</Button>} />
        )}
        {editing !== null && (
          <Form<PersonalNoteInput> layout="vertical" size="small"
            initialValues={editing === 'new' ? { kind: 'knowledge' } : editing} onFinish={(values) => void save(values)}>
            <Form.Item name="kind" label="类型" rules={[{ required: true }]}>
              <Select options={NOTE_KINDS} disabled={saving} />
            </Form.Item>
            <Form.Item name="title" label="标题" rules={[{ required: true, whitespace: true, message: '请输入标题' }]}>
              <Input maxLength={80} disabled={saving} />
            </Form.Item>
            <Form.Item name="content" label="内容" rules={[{ required: true, whitespace: true, message: '请输入内容' }]}>
              <Input.TextArea autoSize={{ minRows: 3, maxRows: 6 }} maxLength={1600} disabled={saving} />
            </Form.Item>
            <Space>
              <Button type="primary" htmlType="submit" loading={saving}>保存资料</Button>
              <Button disabled={saving} onClick={() => setEditing(null)}>取消</Button>
            </Space>
          </Form>
        )}
        {loading && notes.length === 0 && <p role="status">正在加载资料…</p>}
        {!loading && !loadError && notes.length === 0 && editing === null && <p>保存学到的知识，或记下一段想在面试中讲述的经历。</p>}
        {notes.map((note) => (
          <details key={note.id} className="teacher-note">
            <summary>{note.title}<span>{note.kind === 'memory' ? '个人记忆' : '知识笔记'}</span></summary>
            <p>{note.content}</p>
            <Space wrap size={6}>
              <Button size="small" disabled={practiceDisabled} onClick={() => onPractice(practiceFromNote(note))}>用这条练习</Button>
              <Button size="small" disabled={editing !== null || practiceDisabled} onClick={() => edit(note)}>编辑</Button>
              <Popconfirm title="删除这条资料？" okText="删除" cancelText="取消" onConfirm={() => remove(note.id)}>
                <Button size="small" disabled={editing !== null || practiceDisabled}>删除</Button>
              </Popconfirm>
            </Space>
          </details>
        ))}
        {before !== undefined && <Button size="small" loading={loading} onClick={() => void loadMore()}>加载更多</Button>}
      </section>
      <section aria-labelledby="teacher-course-sources">
        <div className="teacher-library-heading"><h3 id="teacher-course-sources">课程知识</h3></div>
        <ul className="teacher-course-sources">
          {LESSON_PRACTICES.map((lesson) => (
            <li key={lesson.labCode}>
              <div>
                <span>{lesson.area}</span>
                <Link to={`/learning/labs/${lesson.labCode}`} onClick={onOpenLesson}>{lesson.title}</Link>
              </div>
              <Button size="small" disabled={practiceDisabled} aria-label={`练习${lesson.title}`} onClick={() => onPractice(lesson)}>练习</Button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
