import { useEffect, useRef, useState } from 'react'
import { Button, Input, Radio, Segmented, Select } from 'antd'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeftOutlined, ReadOutlined, ReloadOutlined } from '@ant-design/icons'
import DataSurface from '@/components/DataSurface'
import PageHeader from '@/components/PageHeader'
import { useAuthSession } from '@/hooks/useAuthSession'
import { courseLessons, coursePath, courseUnits } from './courseMap'
import { filterPractice, practiceQuestions, practiceSet, type PracticeQuestion, type QuestionScope } from './courseQuestions'
import { useQuestionHistory } from './useQuestionHistory'
import './course.css'
import './course-practice.css'

interface Round {
  items: PracticeQuestion[]
  index: number
  missed: PracticeQuestion[]
}

function LessonLink({ item }: { item: PracticeQuestion }) {
  return <Link to={coursePath + '/' + item.lesson.id + '#' + item.anchor} target="_blank" rel="noopener noreferrer">
    <ReadOutlined /> 查看讲义 · {item.lesson.title}
  </Link>
}

function Question({ item, onAnswer, onNext, last }: {
  item: PracticeQuestion
  onAnswer: (correct: boolean) => void
  onNext: () => void
  last: boolean
}) {
  const [choice, setChoice] = useState<number>()
  const [revealed, reveal] = useState(false)
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => { title.current?.focus() }, [])
  return (
    <>
      <h3 id="review-question" ref={title} tabIndex={-1}>{item.question}</h3>
      {item.kind === 'choice' ? (
        <>
          <Radio.Group aria-labelledby="review-question" value={choice} className="review-options"
            onChange={(event) => setChoice(event.target.value)} disabled={revealed}>
            {item.choices.map((label, i) => (
              <Radio value={i} key={i} className={revealed && i === item.answer ? 'review-answer' : undefined}>{label}</Radio>
            ))}
          </Radio.Group>
          {revealed && choice !== undefined ? (
            <div role="status" className="review-feedback">
              <strong>{choice === item.answer ? '答对了' : '答错了，已加入错题'}</strong>
              <p>{item.feedback[choice]}</p>
              {choice !== item.answer && (
                <p>正确选项是「{item.choices[item.answer]}」。{item.feedback[choice] !== item.feedback[item.answer] && item.feedback[item.answer]}</p>
              )}
              <LessonLink item={item} />
            </div>
          ) : null}
          <Button type="primary" disabled={choice === undefined} onClick={() => {
            if (revealed) return onNext()
            reveal(true)
            onAnswer(choice === item.answer)
          }}>{revealed ? last ? '查看本轮结果' : '下一题' : '提交答案'}</Button>
        </>
      ) : (
        <>
          <p>先试着讲给面试官听。说清做法、理由，再举一个自己能算清楚的例子。</p>
          {!revealed ? <Button type="primary" onClick={() => reveal(true)}>对照参考回答</Button> : (
            <>
              <div className="review-feedback" role="status">
                <strong>参考回答</strong>
                <p>{item.answer}</p>
                <LessonLink item={item} />
              </div>
              <div className="review-actions">
                <Button onClick={() => onAnswer(false)}>还要再练</Button>
                <Button type="primary" onClick={() => onAnswer(true)}>能讲清楚</Button>
              </div>
            </>
          )}
        </>
      )}
    </>
  )
}

export default function CoursePracticePage() {
  const { generation } = useAuthSession()
  const [params] = useSearchParams()
  return <Practice key={generation + ':' + params.toString()} params={params} />
}

function Practice({ params }: { params: URLSearchParams }) {
  const origin = courseLessons.find((item) => item.id === params.get('lesson'))
  const [unit, setUnit] = useState<string>(origin?.unit ?? '')
  const [chapter, setChapter] = useState(origin?.id ?? '')
  const [keyword, setKeyword] = useState('')
  const [kind, setKind] = useState(params.get('mode') === 'oral' ? 'oral' : 'choice')
  const [scope, setScope] = useState<QuestionScope>(params.get('scope') === 'miss' ? 'miss' : 'all')
  const [round, setRound] = useState<Round>()
  const { records, record, local } = useQuestionHistory()
  const oral = kind === 'oral'
  const pool = filterPractice(practiceQuestions, unit, chapter, keyword)
  const available = pool.filter((q) => q.kind === kind)
  const missed = available.filter((q) => records[q.id] === 'miss').length
  const fresh = available.filter((q) => !records[q.id]).length
  const size = Math.min(scope === 'miss' ? missed : scope === 'new' ? fresh : available.length, 10)
  const item = round?.items[round.index]
  const summary = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (round && !item) summary.current?.focus()
  }, [round, item])

  function start(items = practiceSet(available, scope, records)) {
    if (items.length) setRound({ items, index: 0, missed: [] })
  }

  function answer(correct: boolean) {
    if (!round || !item) return
    record(item.id, correct, true)
    setRound({ ...round, index: round.index + (oral ? 1 : 0), missed: correct ? round.missed : [...round.missed, item] })
  }

  return (
    <>
      <PageHeader title="课程题库" description={local
        ? '错题和待复习的面试题按账号保存在当前浏览器，独立答对或能讲清楚后移出。'
        : '练习记录只在当前页面有效。登录并允许浏览器存储后可保留错题。'}
        extra={<Link to={origin ? coursePath + '/' + origin.id : coursePath}>
          <ArrowLeftOutlined /> {origin ? '回到本章' : '返回课程教材'}
        </Link>} />
      <div className="course-review">
        {!round ? (
          <DataSurface label="选择练习范围" title="选择练习范围"
            description="每轮最多 10 题。这里可以反复练习，章节自测和实训成绩单独记录。">
            <div className="review-setup">
              <Segmented aria-label="题型" value={kind} onChange={setKind} options={[
                { label: '选择题 · ' + pool.filter((q) => q.kind === 'choice').length, value: 'choice' },
                { label: '面试口述 · ' + pool.filter((q) => q.kind === 'oral').length, value: 'oral' }
              ]} />
              <div className="review-filters">
                <Select aria-label="选择专题" value={unit} onChange={(value) => { setUnit(value); setChapter('') }}
                  options={[{ value: '', label: '全部专题' }, ...courseUnits.map((u) => ({ value: u.id, label: u.title }))]} />
                <Select aria-label="选择章节" value={chapter} onChange={setChapter} showSearch optionFilterProp="label"
                  options={[{ value: '', label: '全部章节' }, ...courseLessons.filter((l) => !unit || l.unit === unit)
                    .map((l) => ({ value: l.id, label: l.title }))]} />
              </div>
              <Input aria-label="搜索题目" placeholder="按题干或知识点筛选，如窗口函数、Shuffle" allowClear
                value={keyword} onChange={(event) => setKeyword(event.target.value)} />
              <Radio.Group aria-label="出题范围" value={scope} onChange={(event) => setScope(event.target.value)}>
                <Radio value="all">全部 {available.length}</Radio>
                <Radio value="new">未练 {fresh}</Radio>
                <Radio value="miss">{oral ? '待复习' : '错题'} {missed}</Radio>
              </Radio.Group>
              {size === 0 && <p role="status">{scope === 'miss' ? '当前范围没有需要重练的题。'
                : scope === 'new' && available.length ? '已练过这个范围的全部题目。' : '没找到题目，试试其他关键词或章节。'}</p>}
              <div className="review-actions">
                <Button type="primary" disabled={!size} onClick={() => start()}>{size ? '开始练习 · ' + size + ' 题' : '开始练习'}</Button>
                {(unit || chapter || keyword || scope !== 'all') && <Button type="text" onClick={() => {
                  setUnit(''); setChapter(''); setKeyword(''); setScope('all')
                }}>清除筛选</Button>}
              </div>
            </div>
          </DataSurface>
        ) : item ? (
          <DataSurface label="当前练习" title={(oral ? '面试口述' : '单选') + ' · ' + (round.index + 1) + ' / ' + round.items.length}
            description={item.lesson.title} extra={<Button type="text" onClick={() => setRound(undefined)}>换一组题</Button>}>
            <Question key={item.id} item={item} onAnswer={answer} last={round.index === round.items.length - 1}
              onNext={() => setRound({ ...round, index: round.index + 1 })} />
          </DataSurface>
        ) : (
          <DataSurface label="本轮结果">
            <h2 ref={summary} tabIndex={-1}>本轮{oral ? '自评能讲清楚' : '答对'} {round.items.length - round.missed.length} / {round.items.length} 题</h2>
            {round.missed.length > 0 && (
              <ol className="review-misses">
                {round.missed.map((q) => <li key={q.id}>{q.question}<br /><LessonLink item={q} /></li>)}
              </ol>
            )}
            <div className="review-actions">
              {round.missed.length > 0 && <Button type="primary" icon={<ReloadOutlined aria-hidden />} onClick={() => start(round.missed)}>重练本轮薄弱题</Button>}
              {size > 0 && <Button onClick={() => start()}>再练一组</Button>}
              <Button onClick={() => setRound(undefined)}>重新选题</Button>
            </div>
          </DataSurface>
        )}
      </div>
    </>
  )
}
