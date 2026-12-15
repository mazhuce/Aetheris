import { Fragment, useEffect, useRef, useState } from 'react'
import { Alert, Button, Collapse, Input, Radio, Space, Tag, Typography } from 'antd'
import { useQueries, useQuery } from '@tanstack/react-query'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Link, useLocation, useParams } from 'react-router-dom'
import { getLearningPath, type CourseProgressAction, type CourseProgressView, type LabCard } from '@/api/learning'
import DataSurface from '@/components/DataSurface'
import PageHeader from '@/components/PageHeader'
import StatusBadge from '@/components/StatusBadge'
import StreamReplayLesson from './StreamReplayLesson'
import CourseCasePanel from './CourseCasePanel'
import { CourseCodeBlock } from './CourseSqlExample'
import { splitReading } from './courseDrills'
import { chapterChecks, checkKey, drillKey, practiceQuestions, readings } from './courseQuestions'
import { useQuestionHistory } from './useQuestionHistory'
import { courseLessons, coursePath, courseUnits, type CourseLesson } from './courseMap'
import { courseProgressChange, useCourseProgress, useFailedCourseActions, useSaveCourseProgress } from './courseProgress'
import './course.css'

const choicesCount = practiceQuestions.filter((q) => q.kind === 'choice').length
const oralCount = practiceQuestions.length - choicesCount

const courseExercises = [...new Map(
  courseLessons.flatMap((lesson) => lesson.practice).map((item) => [item.code, item])
).values()]
const practicePaths = [...new Set(courseExercises.map((item) => item.path))]

type PracticeState = { lab: LabCard } | { loading: true } | { retry: () => void } | { unavailable: true }
type PracticeCatalogue = Map<string, PracticeState>
type LessonProgress = CourseProgressView['lessons'][number]

function usePracticeCatalogue(lesson: CourseLesson | undefined, generation: number): PracticeCatalogue {
  const queries = useQueries({
    queries: practicePaths.map((path) => ({
      queryKey: ['course-learning-path', path, generation],
      queryFn: ({ signal }: { signal: AbortSignal }) => getLearningPath(path, signal),
      enabled: Boolean(lesson),
      // 返回章节时立即刷新本章成绩，其他路径仍遵循全局缓存策略。
      refetchOnMount: lesson?.practice.some((item) => item.path === path) ? 'always' as const : true
    }))
  })
  const catalogue: PracticeCatalogue = new Map()
  for (const [index, path] of practicePaths.entries()) {
    const query = queries[index]
    const labs = new Map(query.data?.modules.flatMap((module) =>
      module.labs.map((lab) => [lab.code, lab] as const)
    ))
    const retry = () => void query.refetch()
    for (const { code } of courseExercises.filter((item) => item.path === path)) {
      const lab = labs.get(code)
      catalogue.set(code, query.isError ? { retry }
        : lab ? { lab }
        : query.isPending ? { loading: true }
        : { unavailable: true })
    }
  }
  return catalogue
}

function practiceSummary(codes: string[], catalogue: PracticeCatalogue) {
  const state = codes.map((code) => catalogue.get(code)!)
  const labs = state.flatMap((item) => 'lab' in item ? [item.lab] : [])
  return {
    passed: labs.filter((lab) => lab.status === 'passed').length,
    published: labs.length,
    unknown: state.filter((item) => 'retry' in item).length,
    pending: state.some((item) => 'loading' in item)
  }
}

function CourseOutline({ lessonId, catalogue, lessons }: {
  lessonId?: string
  catalogue: PracticeCatalogue
  lessons: Map<string, LessonProgress>
}) {
  const [search, setSearch] = useState('')
  const [mobileOpen, setMobileOpen] = useState(false)
  const current = courseLessons.find((lesson) => lesson.id === lessonId)?.unit
  const [expanded, setExpanded] = useState<string>()
  const outline = useRef<HTMLDivElement>(null)
  useEffect(() => {
    setExpanded(undefined)
    setMobileOpen(false)
    setSearch('')
  }, [lessonId])
  useEffect(() => {
    const area = outline.current
    const selected = area?.querySelector<HTMLElement>('[aria-current="page"]')
    if (area && selected && !search && !expanded) {
      const gap = selected.getBoundingClientRect().top - area.getBoundingClientRect().top
      if (gap < 0 || gap > area.clientHeight - selected.clientHeight) area.scrollTop += gap - area.clientHeight / 3
    }
  }, [expanded, search, lessonId, mobileOpen])
  const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const visible = courseLessons.filter((lesson) => {
    const index = [
      courseUnits.find((unit) => unit.id === lesson.unit)?.title,
      lesson.title,
      lesson.objective,
      ...lesson.concepts,
      ...lesson.practice.flatMap((item) => {
        const state = catalogue.get(item.code)
        return [item.code, state && 'lab' in state ? state.lab.title : item.title]
      })
    ].join(' ').toLowerCase()
    return terms.every((term) => index.includes(term))
  })
  const total = practiceSummary(courseExercises.map((item) => item.code), catalogue)

  return (
    <nav className="course-outline" aria-label="课程目录">
      <h2>
        <span>课程目录</span>
        <button className="course-outline-toggle" type="button" aria-expanded={mobileOpen}
          aria-controls="course-outline-content" onClick={() => setMobileOpen((open) => !open)}>
          <span>课程目录</span>
          <span>{mobileOpen ? '收起目录' : '展开目录'}</span>
        </button>
      </h2>
      <div id="course-outline-content" className={mobileOpen ? 'is-open' : undefined}>
        <p className="course-outline-progress">
          {total.pending ? '正在读取实训进度'
            : total.published > 0 ? `已通过 ${total.passed} / ${total.published} 道可练实训`
            : '暂无可用实训进度'}
          {total.unknown > 0 && ' · 部分进度读取失败'}
          {!total.pending && total.published > 0 && total.published + total.unknown < courseExercises.length
            && ` · ${courseExercises.length - total.published - total.unknown} 道暂未开放`}
        </p>
        <Input
          aria-label="查找章节或知识点"
          placeholder="查找章节或知识点"
          value={search}
          allowClear
          onChange={(event) => setSearch(event.target.value)}
        />
        <div className="course-outline-units" ref={outline}>
          {courseUnits.map((unit) => {
            const items = visible.filter((item) => item.unit === unit.id)
            const open = terms.length > 0 || unit.id === (expanded ?? current)
            return items.length > 0 && (
              <section key={unit.id}>
                <h3>
                  <button type="button" disabled={terms.length > 0} aria-expanded={open}
                    onClick={() => setExpanded(open ? '' : unit.id)}>
                    {unit.title}<span>{items.length} 章</span>
                  </button>
                </h3>
                {open && <ol>
                  {items.map((item) => {
                    const state = lessons.get(item.id)
                    return (
                      <li key={item.id}>
                        <Link
                          onClick={() => setMobileOpen(false)}
                          to={`${coursePath}/${item.id}`}
                          aria-current={item.id === lessonId ? 'page' : undefined}
                        >
                          {item.title}
                        </Link>
                        {(state?.read || state?.selfCheckPassed) && (
                          <span className="course-outline-lesson-state">
                            {state.read && '已读'}
                            {state.read && state.selfCheckPassed && ' · '}
                            {state.selfCheckPassed && '自测已通过'}
                          </span>
                        )}
                      </li>
                    )
                  })}
                </ol>}
              </section>
            )
          })}
          {visible.length === 0 && <p role="status">未找到相关章节。</p>}
        </div>
      </div>
    </nav>
  )
}

function LessonCase({ lessonId }: { lessonId: string }) {
  const cases = useQuery({
    queryKey: ['textbook-cases'],
    queryFn: () => import('./courseCases').then((module) => module.courseCases),
    staleTime: Infinity
  })
  const task = cases.data?.[lessonId]
  return (
    <div id="case-practice">
      {task ? <CourseCasePanel task={task} /> : cases.isPending ? <p role="status">正在读取模拟工单…</p> :
        <Alert type="warning" message="本章工单暂时无法读取" action={<Button onClick={() => void cases.refetch()}>重新读取工单</Button>} />}
    </div>
  )
}

function LessonReading({ source }: { source: string }) {
  const { intro, sections } = splitReading(source)
  const { record, local } = useQuestionHistory()
  const [choices, setChoices] = useState<Record<string, number | undefined>>({})
  const correct = sections.filter(({ id, drill }) => choices[id] === drill.answer).length

  return (
    <div className="course-reading">
      <div className="course-drill-summary">
        <strong>随堂练习 · 已答对 {correct} / {sections.length} 题</strong>
        <span>选完就能看解析。{local ? '错题可在题库里重练。' : '当前作答离开本章后清空。'}随堂题不计入自测或实训成绩。</span>
      </div>
      <ReactMarkdown components={{ pre: CourseCodeBlock }} remarkPlugins={[remarkGfm]} skipHtml>{intro}</ReactMarkdown>
      {sections.map(({ id, drill, text }, index) => {
        const choice = choices[id]
        const right = choice === drill.answer
        return (
          <Fragment key={id}>
            <section className="course-drill" aria-label={`随堂练习 ${index + 1}`}>
              <span>随堂练习 {index + 1} / {sections.length} · 单选</span>
              <h3 id={id}>{drill.question}</h3>
              <Radio.Group
                aria-labelledby={id}
                value={choice}
                onChange={(event) => {
                  setChoices((previous) => ({ ...previous, [id]: event.target.value }))
                  record(drillKey(id), event.target.value === drill.answer)
                }}
              >
                {drill.choices.map(([label], i) => <Radio value={i} key={label}>{label}</Radio>)}
              </Radio.Group>
              <div role="status" aria-live="polite" className="course-drill-result">
                {choice !== undefined && (
                  <p className={right ? 'is-correct' : 'is-incorrect'}>
                    <strong>{right ? '答对了。' : '再想一想。'}</strong>
                    {drill.choices[choice][1]}
                  </p>
                )}
              </div>
            </section>
            <ReactMarkdown components={{ pre: CourseCodeBlock }} remarkPlugins={[remarkGfm]} skipHtml>{text}</ReactMarkdown>
          </Fragment>
        )
      })}
    </div>
  )
}

function LessonCheck({ lesson, passed, onPass, signedIn }: {
  lesson: CourseLesson
  passed: boolean
  onPass: () => void
  signedIn: boolean
}) {
  const questions = chapterChecks(lesson)
  const [step, setStep] = useState(0)
  const [choice, setChoice] = useState<number>()
  const [submitted, setSubmitted] = useState(false)
  const { record } = useQuestionHistory()
  const check = questions[step]
  const correct = choice === check.answer
  const last = step === questions.length - 1

  return (
    <DataSurface
      title={<span id="chapter-check">章节自测</span>}
      description={`共 ${questions.length} 题。答错可以重试，${signedIn ? '' : '登录后'}全部答对才记录自测通过。实训成绩另计。`}
      extra={passed && <StatusBadge tone="success" dot={false}>自测已通过</StatusBadge>}
    >
      <p id="course-check-question"><strong>第 {step + 1} 题　</strong>{check.question}</p>
      <Radio.Group
        aria-labelledby="course-check-question"
        value={choice}
        disabled={submitted && correct}
        onChange={(event) => {
          setChoice(event.target.value as number)
          setSubmitted(false)
        }}
        className="course-check"
      >
        <Space direction="vertical">
          {check.choices.map((option, index) => <Radio key={option} value={index}>{option}</Radio>)}
        </Space>
      </Radio.Group>
      {submitted && correct ? (
        <Button onClick={() => {
          setStep(last ? 0 : step + 1)
          setChoice(undefined)
          setSubmitted(false)
        }}>{last ? '再测一次' : '下一题'}</Button>
      ) : (
        <Button disabled={choice === undefined || submitted} onClick={() => {
          setSubmitted(true)
          record(checkKey(lesson.id, step), correct)
          if (correct && last && !passed) onPass()
        }}>检查答案</Button>
      )}
      {submitted && (
        <Alert
          className="course-check-result"
          showIcon
          type={correct ? 'success' : 'info'}
          message={correct ? '回答正确' : '再核对一下'}
          description={check.explanation}
        />
      )}
    </DataSurface>
  )
}

function LessonPractice({ lesson, catalogue }: { lesson: CourseLesson; catalogue: PracticeCatalogue }) {
  const progress = practiceSummary(lesson.practice.map((item) => item.code), catalogue)
  const retries = new Set(lesson.practice.flatMap(({ code }) => {
    const state = catalogue.get(code)
    return state && 'retry' in state ? [state.retry] : []
  }))
  const nextExercise = lesson.practice.find(({ code }) => {
    const state = catalogue.get(code)
    return state && 'lab' in state && state.lab.status !== 'passed'
  })

  return (
    <DataSurface
      title="系统实训"
      extra={(
        <Space wrap>
          {progress.published > 0 && (
            <Typography.Text type="secondary">
              本章实训已通过 {progress.passed} / {progress.published}
            </Typography.Text>
          )}
          {retries.size > 0 && (
            <Button size="small" onClick={() => retries.forEach((retry) => retry())}>重试加载</Button>
          )}
        </Space>
      )}
    >
      <ul className="course-practice-list">
        {lesson.practice.map((exercise) => {
          const state = catalogue.get(exercise.code)!
          const lab = 'lab' in state ? state.lab : undefined
          const title = lab?.title ?? exercise.title
          const action = lab?.status === 'passed' ? '复习实训'
            : lab?.status === 'in_progress' ? '继续实训'
            : exercise.code === nextExercise?.code ? '先做这题' : '进入实训'

          return (
            <li key={exercise.code}>
              <span>
                <strong>{title}</strong>
                {lab && <Typography.Text type="secondary">{lab.estimatedMinutes} 分钟</Typography.Text>}
              </span>
              {lab ? (
                <Space wrap>
                  {lab.status === 'passed' && <StatusBadge tone="success">已通过</StatusBadge>}
                  {lab.status === 'in_progress' && <StatusBadge tone="warning">进行中</StatusBadge>}
                  <Link to={`/learning/labs/${exercise.code}?lesson=${lesson.id}`} aria-label={`${action}：${title}`}>
                    {action}
                  </Link>
                </Space>
              ) : (
                <Typography.Text type="secondary">
                  {'loading' in state ? '正在加载'
                    : 'retry' in state ? '暂时无法确认实训状态'
                    : '当前环境暂未开放'}
                </Typography.Text>
              )}
            </li>
          )
        })}
      </ul>
      {lesson.project && (
        <Link to={`/learning/projects/${lesson.project.code}?lesson=${lesson.id}`}>实战项目 · {lesson.project.title}</Link>
      )}
    </DataSurface>
  )
}

export default function LearningCoursePage() {
  const { lessonId } = useParams()
  const { hash } = useLocation()
  const index = lessonId ? courseLessons.findIndex((lesson) => lesson.id === lessonId) : 0
  const lesson = courseLessons[index]
  const reading = lesson ? readings[`./course-content/${lesson.id}.md`] : ''
  const firstExample = reading.match(/^~~~course-sql ([a-z0-9-]+)/m)?.[1]
  const previous = courseLessons[index - 1]
  const next = courseLessons[index + 1]
  const title = useRef<HTMLSpanElement>(null)
  const progress = useCourseProgress()
  const catalogue = usePracticeCatalogue(lesson, progress.generation)
  const { mutate: save, isPending: saving, variables } = useSaveCourseProgress(progress.generation)
  const failedActions = useFailedCourseActions(progress.generation, lesson?.id)
  const visit = useRef('')
  const lessons = new Map(progress.data?.lessons.map((item) => [item.lessonId, item]))
  const currentProgress = lesson && lessons.get(lesson.id)
  const knownLessons = courseLessons.flatMap((item) => {
    const state = lessons.get(item.id)
    return state ? [state] : []
  })
  const currentWrite = variables?.session.generation === progress.generation && variables?.lessonId === lesson?.id
  const openedLesson = lessonId && lesson?.id

  useEffect(() => {
    if (!progress.enabled || !openedLesson) return
    const key = `${progress.generation}:${openedLesson}`
    if (visit.current === key) return
    visit.current = key
    save(courseProgressChange(openedLesson, 'visit'))
  }, [openedLesson, progress.enabled, progress.generation, save])

  useEffect(() => {
    const target = hash && document.getElementById(hash.slice(1))
    if (target && target.closest('.course-body')) target.scrollIntoView?.({ block: 'start' })
    else if (lessonId) title.current?.focus()
  }, [hash, lessonId])

  function saveLesson(action: CourseProgressAction) {
    if (!lesson || !progress.enabled) return
    if (!lessonId && action !== 'visit' && progress.data?.lastLessonId !== lesson.id) {
      save(courseProgressChange(lesson.id, 'visit'))
    }
    save(courseProgressChange(lesson.id, action))
  }

  return (
    <>
      <PageHeader
        title="课程教材"
        description={`${courseUnits.length} 个专题 · ${courseLessons.length} 章 · ${choicesCount} 道选择题 · ${oralCount} 道面试题`}
        extra={(
          <Space wrap size="middle">
            {progress.resume && !lessonId && (
              <Link className="course-resume" to={`${coursePath}/${progress.resume.id}`}>
                继续上次学习 · {progress.resume.title}
              </Link>
            )}
            <Link to={coursePath + '/practice?scope=miss'}>复习错题</Link>
            <Link className="course-practice-button" to={coursePath + '/practice'}>进入题库</Link>
          </Space>
        )}
        meta={progress.data && (
          <Space wrap>
            <span>教材已读 {knownLessons.filter((item) => item.read).length} / {courseLessons.length} 章</span>
            <span>自测已通过 {knownLessons.filter((item) => item.selfCheckPassed).length} / {courseLessons.length} 章</span>
          </Space>
        )}
      />
      <div className="course-layout">
        <CourseOutline lessonId={lesson?.id} catalogue={catalogue} lessons={lessons} />
        {lesson ? (
          <article className="course-body" key={`${progress.generation}:${lesson.id}`}>
            {progress.isError && (
              <Alert
                type="warning"
                message="暂时无法读取教材进度"
                action={<Button size="small" onClick={() => void progress.refetch()}>重试读取</Button>}
              />
            )}
            {failedActions.length > 0 && (
              <Alert
                type="warning"
                message="本次教材进度未同步"
                action={<Button size="small" onClick={() => failedActions.forEach((action) => save(courseProgressChange(lesson.id, action)))}>重试保存</Button>}
              />
            )}
            <DataSurface
              title={<span ref={title} className="course-lesson-heading" tabIndex={-1}>{lesson.title}</span>}
              description={lesson.objective}
            >
              {(lesson.prerequisites?.length || lesson.concepts.length > 0) ? (
                <div className="course-lesson-context">
                  {lesson.prerequisites?.length ? (
                    <div>
                      <strong>前置章节</strong>
                      {lesson.prerequisites.map((id) => {
                        const required = courseLessons.find((item) => item.id === id)
                        return required && <Link key={id} to={`${coursePath}/${id}`}>{required.title}</Link>
                      })}
                    </div>
                  ) : null}
                  <div>
                    <strong>知识点</strong>
                    {lesson.concepts.map((concept) => <Tag key={concept}>{concept}</Tag>)}
                  </div>
                  <nav aria-label="本章练习">
                    {firstExample
                      ? <Link to={`#example-${firstExample}`}>动手练 SQL</Link>
                      : <Link to="#case-practice">去做模拟工单</Link>}
                    <Link to="#chapter-check">做本章自测</Link>
                    <Link to="#chapter-interview">面试问答</Link>
                  </nav>
                </div>
              ) : null}
              <LessonReading source={reading} />
              <div className="course-end-actions">
                <Link to={coursePath + '/practice?lesson=' + lesson.id}>练本章选择题</Link>
                {progress.enabled && (
                  <Button
                    disabled={Boolean(currentProgress?.read)}
                    loading={Boolean(currentWrite && saving && variables.action === 'read')}
                    onClick={() => saveLesson('read')}
                  >
                    {currentProgress?.read ? '本章已读' : '标记本章已读'}
                  </Button>
                )}
              </div>
            </DataSurface>
            {lesson.id === 'realtime' && <StreamReplayLesson />}
            {!firstExample && <LessonCase lessonId={lesson.id} />}
            <LessonCheck
              signedIn={progress.enabled}
              lesson={lesson}
              passed={Boolean(currentProgress?.selfCheckPassed)}
              onPass={() => saveLesson('pass-check')}
            />
            {(lesson.practice.length > 0 || lesson.project) && <LessonPractice lesson={lesson} catalogue={catalogue} />}
            <DataSurface title={<span id="chapter-interview">面试常问</span>} description="先用自己的话回答，再展开参考要点。"
              extra={<Link to={coursePath + '/practice?mode=oral&lesson=' + lesson.id}>口述练习</Link>}>
              <Collapse items={lesson.interview.map((item) => ({
                key: item.question,
                label: item.question,
                children: <p>{item.answer}</p>
              }))} />
            </DataSurface>
            <nav className="course-pagination" aria-label="章节切换">
              {previous && <Link to={`${coursePath}/${previous.id}`}>上一章 · {previous.title}</Link>}
              {next
                ? <Link to={`${coursePath}/${next.id}`}>下一章 · {next.title}</Link>
                : <Link to="/learning/portfolio">前往求职作品</Link>}
            </nav>
          </article>
        ) : (
          <DataSurface title="没有找到该章节">
            <Link to={coursePath}>返回课程起始页</Link>
          </DataSurface>
        )}
      </div>
    </>
  )
}
