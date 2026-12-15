// Opt-in learner checks. Use only the dedicated local learner in learning-smoke.mjs.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const content = fileURLToPath(new URL('../apps/web/src/pages/learning/course-content/', import.meta.url))
const course = '/learning/course'
const sourceExamples = fs.readdirSync(content)
  .filter((file) => file.endsWith('.md'))
  .map((file) => ({
    chapter: file.slice(0, -3),
    count: fs.readFileSync(path.join(content, file), 'utf8').match(/^~~~course-sql [a-z0-9-]+\s*$/gm)?.length ?? 0
  })).filter((info) => info.count > 0)

function actions({ waitFor, evalJs, capture }) {
  async function expect(test, label, timeout = 10000) {
    if (await waitFor(async () => !!await evalJs(test), timeout, 120)) return
    await capture('textbook-failure.png')
    throw new Error('教材验证未通过，' + label)
  }
  async function click(label, scope = 'body') {
    const button = `[...document.querySelectorAll(${JSON.stringify(scope + ' button')})].find(node =>
      !node.disabled && !node.classList.contains('ant-btn-loading') && node.innerText.replace(/\\s/g, '') === ${JSON.stringify(label.replace(/\s/g, ''))})`
    await expect(button + ' !== undefined', '找不到按钮 ' + label)
    await evalJs(button + '.click()')
  }
  async function input(selector, value, type = 'HTMLInputElement') {
    await expect(`document.querySelector(${JSON.stringify(selector)}) !== null`, '找不到输入框 ' + selector)
    await evalJs(`(() => {
      const field = document.querySelector(${JSON.stringify(selector)})
      Object.getOwnPropertyDescriptor(${type}.prototype, 'value').set.call(field, ${JSON.stringify(value)})
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })()`)
  }
  return { expect, click, input }
}

export async function runCourseSmoke(context) {
  const { origin, checks, evalJs, gotoReady, capture, narrowPreview } = context
  const { expect, click, input } = actions(context)
  const open = async (slug) => {
    await gotoReady(origin + course + '/' + slug, 170)
    await expect(`document.querySelectorAll('.course-drill').length === 5`, '课程内容 ' + slug)
  }
  await open('sql')
  const counts = await evalJs(`document.body.innerText.match(/(\\d+) 个专题 · (\\d+) 章 · (\\d+) 道选择题 · (\\d+) 道面试题/)?.slice(1).map(Number)`)
  if (!counts) throw new Error('教材页没有显示题量')
  checks.textbookCounts = counts
  checks.textbookOutline = await evalJs(`document.querySelectorAll('.course-outline h3 button').length === ${counts[0]}`)
  await expect(`!document.querySelector('.course-outline-progress')?.innerText.includes('正在读取')`, '课程读取进度')
  await capture('course-entry.png')
  checks.textbookNarrow = await narrowPreview('course-entry')
  await evalJs(`document.querySelector('nav[aria-label="本章练习"] a[href$="#example-sql-1"]').click()`)
  await expect(`location.hash === '#example-sql-1' && document.querySelector('#example-sql-1').getBoundingClientRect().top < innerHeight`, '直达本章 SQL')

  // Pace successive chapter visits and SQL runs under the same gateway budget as a learner.
  const outputs = {}
  const solutions = {}
  const errors = []
  let nextQuery = 0
  const run = async (box, name) => {
    for (let i = 0; i < 2; i++) {
      const delay = nextQuery - Date.now()
      if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay))
      nextQuery = Date.now() + 1750
      await evalJs(box + `.querySelector('button.ant-btn-primary').click()`)
      await expect(box + `.querySelector('.course-example-output, [role=alert]') !== null`, '等待示例 ' + name)
      const error = await evalJs(box + `.querySelector('[role=alert]')?.innerText`)
      if (!error) {
        return evalJs(`Array.from(${box}.querySelectorAll('tbody tr'), row => Array.from(row.cells, cell =>
          cell.querySelector('em') ? null : cell.textContent))`)
      }
      const seconds = Number(error.match(/(\d+) 秒后再试/)?.[1])
      if (i === 0 && seconds > 0 && seconds <= 60) {
        checks.courseRetryAfter = (checks.courseRetryAfter || 0) + 1
        nextQuery = Date.now() + (seconds + 1) * 1000
        continue
      }
      errors.push({ name, error })
      return
    }
  }
  for (const { chapter, count } of [...sourceExamples].sort((a, b) => Number(b.chapter === 'sql') - Number(a.chapter === 'sql'))) {
    if (chapter !== 'sql') await open(chapter)
    await expect(`document.querySelectorAll('.course-example').length === ${count}`, '示例数量 ' + chapter)
    for (let i = 0; i < count; i++) {
      const name = chapter + '-' + (i + 1)
      const box = `document.querySelectorAll('.course-example')[${i}]`
      const data = await run(box, name)
      if (!data) continue
      outputs[name] = data
      if (name === 'sql-1') {
        checks.textbookFirstQuery = data.map(([id, , value]) => id + '-' + Number(value)).join('|') === 'A01-24|A02-32|A03-16'
        await evalJs(box + `.scrollIntoView({block:'center',behavior:'instant'})`)
        await capture('course-sql-output.png')
        checks.textbookOutputNarrow = await narrowPreview('course-sql-output')
        await click('修改 SQL', '.course-example')
        await input('.course-example textarea', 'WITH sample(n) AS (VALUES (6), (7)) SELECT SUM(n) AS total FROM sample', 'HTMLTextAreaElement')
        await expect(`!document.querySelector('.course-example-output')`, '修改后清除上次结果')
        const edited = await run(box, 'sql-edited')
        checks.textbookEditedQuery = edited?.[0]?.[0] === '13'
        await click('恢复示例', '.course-example')
        await expect(`document.querySelector('.course-example textarea').value.includes('A01') && !document.querySelector('.course-example-output')`, '恢复示例并清除结果')
        checks.textbookEditAndRestore = true
      }
      const openTask = `[...${box}.querySelectorAll('button')].find(el => el.innerText.trim() === '变式练习')`
      await expect(openTask + ' !== undefined', '找不到变式练习 ' + name)
      await evalJs(openTask + '.click()')
      await expect(box + `.querySelector('.course-example-task') !== null`, '打开练习 ' + name)
      if (name === 'sql-1') {
        await run(box, 'unchanged')
        await expect(box + `.querySelector('.is-incorrect')?.innerText.includes('需要 1 行')`, '原样运行不能完成新需求')
        checks.textbookWrongAnswer = true
      }
      await evalJs(box + `.querySelector('.course-example-help details:last-child summary').click()`)
      const query = await evalJs(box + `.querySelector('.course-example-help pre code').textContent`)
      await evalJs(box + `.querySelector('.course-example-help details:last-child summary').click()`)
      await input('textarea[aria-label="练习 SQL"]', query, 'HTMLTextAreaElement')
      const result = await run(box, 'exercise-' + name)
      if (result && await evalJs(box + `.querySelector('.is-correct') !== null`)) {
        solutions[name] = result
      } else if (result) {
        errors.push({ name, error: await evalJs(box + `.querySelector('.is-incorrect')?.innerText`) || '参考答案没有通过样本核对' })
      }
      if (name === 'sql-1') {
        await evalJs(box + `.scrollIntoView({block:'center',behavior:'instant'})`)
        await capture('course-sql-practice.png')
        checks.courseSqlPracticeNarrow = await narrowPreview('course-sql-practice')
      }
      await click('返回示例', '.course-example')
    }
  }
  checks.textbookExercises = Object.keys(solutions).length
  checks.textbookExamples = Object.keys(outputs).length
  checks.textbookSql = errors.length === 0 && checks.textbookExamples >= 30 && checks.textbookExercises === checks.textbookExamples
  if (errors.length) checks.textbookSqlErrors = errors
  if (process.env.AETHERIS_SMOKE_OUTPUT) {
    fs.writeFileSync(path.join(process.env.AETHERIS_SMOKE_OUTPUT, 'textbook-sql-results.json'), JSON.stringify({ outputs, solutions, errors }, null, 2))
  }

  await open('sql-top')
  await evalJs(`document.querySelector('#chapter-check').scrollIntoView({ block: 'center' })`)
  for (const [step, answer] of [1, 0, 2].entries()) {
    await expect(`document.querySelector('#course-check-question')?.innerText.includes('第 ${step + 1} 题')`, '第 ' + (step + 1) + ' 道自测')
    await evalJs(`document.querySelectorAll('.course-check input')[${answer}].click()`)
    await click('检查答案', '.course-body')
    await expect(`document.querySelector('.course-check-result')?.innerText.includes('回答正确')`, '自测反馈')
    if (step < 2) await click('下一题', '.course-body')
  }
  await expect(`document.querySelector('.course-body').innerText.includes('自测已通过')`, '教材自测保存')
  await open('sql-top')
  await expect(`document.querySelector('.course-body').innerText.includes('自测已通过')`, '重新打开教材读取自测记录')
  checks.textbookPassed = true

  await gotoReady(origin + course + '/practice?lesson=sql-top', 180)
  const setup = `document.querySelector('.review-setup')`
  await expect(setup + `?.innerText.includes('选择题 · 8')`, '本章题库')
  await input('input[aria-label="搜索题目"]', '甲商品有两笔销售')
  await click('开始练习 · 1 题', '.course-review')
  await expect(`document.querySelector('#review-question')?.innerText.includes('甲商品有两笔')`, '按题干查找')
  await evalJs(`document.querySelector('.review-options input').click()`)
  await click('提交答案', '.course-review')
  await expect(`document.querySelector('.review-feedback a')?.href.endsWith('/sql-top#sql-top-input')`, '错题定位到讲义原题')
  await capture('course-review-feedback.png')
  checks.questionNarrow = await narrowPreview('course-review-feedback')
  await click('查看本轮结果', '.course-review')
  await expect(`document.querySelector('.course-review h2')?.innerText.includes('0 / 1 题')`, '错题汇总')
  await gotoReady(origin + course + '/practice?lesson=sql-top&scope=miss', 180)
  await click('开始练习 · 1 题', '.course-review')
  await expect(`document.querySelectorAll('.review-options input').length === 3`, '错题重新打开')
  await evalJs(`document.querySelectorAll('.review-options input')[2].click()`)
  await click('提交答案', '.course-review')
  await expect(`document.querySelector('.review-feedback')?.innerText.includes('答对了')`, '独立复练')
  await click('查看本轮结果', '.course-review')
  await click('重新选题', '.course-review')
  await expect(setup + `?.innerText.includes('当前范围没有需要重练的题')`, '已掌握的题移出错题')
  checks.textbookRetry = true

  await gotoReady(origin + course + '/practice?lesson=sql-top&mode=oral', 180)
  await input('input[aria-label="搜索题目"]', '用 LIMIT 2 为什么不够')
  await click('开始练习 · 1 题', '.course-review')
  await click('对照参考回答', '.course-review')
  await expect(`document.querySelector('.review-feedback')?.innerText.includes('只限制整份结果')`, '面试口述参考')
  await click('还要再练', '.course-review')
  await click('重练本轮薄弱题', '.course-review')
  await click('对照参考回答', '.course-review')
  await click('能讲清楚', '.course-review')
  await expect(`document.querySelector('.course-review h2')?.innerText.includes('自评能讲清楚 1 / 1')`, '自评复习')
  checks.textbookOral = true
  await gotoReady(origin + course + '/practice', 220)
  await expect(setup + `?.innerText.includes('选择题 · ' + ${counts[2]})`, '完整题库')
  await capture('course-bank.png')
  checks.questionBankNarrow = await narrowPreview('course-bank')

  // Work from the table as a student would. Include a wrong calculation and a bad decision.
  const cases = [
    ['spark-start', ['７', '120'], 1],
    ['mysql', ['3', '20.00'], 1],
    ['linux', ['L01', '42'], 0],
    ['hadoop', ['23', '01:27'], 1],
    ['warehouse', ['170', '80', '90'], 2]
  ]
  for (const [chapter, values, action] of cases) {
    await open(chapter)
    await evalJs(`document.querySelector('nav[aria-label="本章练习"] a[href$="#case-practice"]').click()`)
    await expect(`location.hash === '#case-practice' && document.querySelectorAll('.case-field input').length === ${values.length}`, '工单 ' + chapter)
    const fill = (i, value) => input('.case-field:nth-child(' + (i + 1) + ') input', value)
    for (const [i, value] of values.entries()) await fill(i, value)
    if (chapter === 'spark-start') {
      await fill(1, '80')
      await click('核对记录', '.course-case')
      await expect(`document.querySelector('.case-summary').innerText.includes('1 / 2') && !document.querySelector('.case-decision')`, '填错不进入处理方案')
      await fill(1, '120')
    }
    await click('核对记录', '.course-case')
    await expect(`document.querySelectorAll('.case-decision input').length === 3`, '读取方案 ' + chapter)
    if (chapter === 'spark-start') {
      await evalJs(`document.querySelector('.case-decision input').click()`)
      await click('确认处理方案', '.case-decision')
      await expect(`document.querySelector('.case-retry')?.innerText.includes('Driver')`, '错误方案说明')
      checks.caseCorrection = true
    }
    await evalJs(`document.querySelectorAll('.case-decision input')[${action}].click()`)
    await click('确认处理方案', '.case-decision')
    await expect(`document.querySelector('.case-pass')?.innerText.includes('工单练习完成')`, '完成工单 ' + chapter)
    if (chapter === 'spark-start' || chapter === 'linux') {
      await evalJs(`document.querySelector('.course-case').scrollIntoView({block:'start',behavior:'instant'})`)
      await capture('work-order-' + chapter + '.png')
      checks[chapter + 'Narrow'] = await narrowPreview('work-order-' + chapter)
    }
    await click('重新练习', '.course-case')
    await expect(`!document.querySelector('.case-decision') && [...document.querySelectorAll('.case-field input')].every(el => !el.value)`, '清空工单 ' + chapter)
  }
  checks.verifiedCases = cases.map(([chapter]) => chapter)
}

// Project must have reached the corrected edition through the workspace in the same session.
export async function runCareerSmoke(context) {
  const { origin, checks, gotoReady, capture, narrowPreview, send, profile, waitFor, evalJs } = context
  const { expect, click, input } = actions(context)
  await gotoReady(origin + '/learning/projects/proj-gmv', 300)
  await expect(`document.querySelector('.gmv-entry a[href="/learning/portfolio"]') !== null`, '交接单到求职作品的入口')
  await evalJs(`document.querySelector('.gmv-entry a[href="/learning/portfolio"]').click()`)
  await expect(`document.querySelector('.portfolio-report')?.innerText.includes('335.40 元')`, '求职页的更正日报')
  checks.careerFromProject = await evalJs(`['932.40', '534.40', '398.00', '199.00'].every(v => document.querySelector('.portfolio-report').innerText.includes(v))`)
  await click('整理简历', '.gmv-resume')
  await expect(`document.querySelector('.gmv-resume textarea')?.value.includes('335.40 元')`, '简历文字')
  await capture('portfolio-resume.png')
  checks.careerNarrow = await narrowPreview('portfolio-resume')
  const downloadPath = path.join(profile, 'portfolio-export')
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath })
  const exported = (name, extra) => {
    const file = fs.readdirSync(downloadPath).find((entry) => entry.endsWith(name))
    if (!file) return false
    const contents = fs.readFileSync(path.join(downloadPath, file), 'utf8')
    return ['模拟', '932.40', '534.40', '398.00', '335.40', '199.00', extra].every((s) => contents.includes(s))
      && !/核对门店合计与日报|FROM gmv_|SELECT |password|api.key|Bearer /i.test(contents)
  }
  await click('下载 TXT', '.gmv-resume')
  checks.careerResumeFile = await waitFor(() => exported('成交日报项目简历.txt', '数据开发模拟项目'), 5500)
  await click('面试口述稿', '.gmv-resume')
  await click('下载 TXT', '.gmv-resume')
  checks.careerSpeakingFile = await waitFor(() => exported('成交日报面试口述稿.txt', '我用模拟订单'), 5500)
  await click('导出证据包')
  checks.careerEvidenceFile = await waitFor(() => exported('.md', '门店 9001'), 5500)
  await evalJs(`document.querySelector('.portfolio-project a[href="/learning/interview?project=proj-gmv"]').click()`)
  const questions = [['成交额口径', '335.40'], ['首批对账差额', '398.00'], ['发布前核对', '门店汇总'], ['次日补数重发', '199.00']]
  for (const [index, [title, evidence]] of questions.entries()) {
    await expect(`document.querySelector('.gmv-interview-question-heading h2')?.innerText === ${JSON.stringify(title)}`, title)
    if (index === 0) {
      await input('.gmv-interview-answer textarea', '口述练习，仅保留本题', 'HTMLTextAreaElement')
      checks.careerRobot = await evalJs(`!!document.querySelector('.gmv-interview-avatar .anticon-robot') && !document.querySelector('.gmv-interview-avatar img')`)
    } else {
      await expect(`document.querySelector('.gmv-interview-answer textarea')?.value === ''`, '下一题不复用旧提纲')
    }
    await click('答完了，查看要点', '.gmv-interview')
    await expect(`document.querySelector('.gmv-interview-evidence')?.innerText.includes(${JSON.stringify(evidence)})`, title + '引用日报')
    if (index === 1) {
      await capture('portfolio-interview.png')
      checks.projectInterviewNarrow = await narrowPreview('portfolio-interview')
    }
    await click(index === 0 ? '还要再练' : '我能讲清楚', '.gmv-interview')
  }
  await expect(`document.querySelector('button[aria-label="复练成交额口径"]') !== null`, '按薄弱项复练项目面试')
  await evalJs(`document.querySelector('button[aria-label="复练成交额口径"]').click()`)
  await click('答完了，查看要点', '.gmv-interview')
  await click('我能讲清楚', '.gmv-interview')
  await expect(`document.querySelector('.gmv-interview-results') && !document.querySelector('.gmv-interview-results button')`, '结束项目面试')
  checks.careerOral = true
}
