#!/usr/bin/env node
// Learner smoke. Only AETHERIS_SMOKE_GMV=1 writes a project to the local test account.
// Covers login, path switch, course, SQL workspace, career
// and expert drawer. Credentials come from AETHERIS_E2E_* env vars or the
// git-ignored configs/security/private/e2e-learner.env; never printed.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { checkLesson, runGmvSmoke } from './gmv-smoke.mjs'
import { runCareerSmoke, runCourseSmoke } from './course-smoke.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const origin = process.env.AETHERIS_WEB_ORIGIN ?? 'http://127.0.0.1:5173'
const chromePath = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const screenshotDir = process.env.AETHERIS_SMOKE_OUTPUT

function readCredentials() {
  if (process.env.AETHERIS_E2E_USERNAME && process.env.AETHERIS_E2E_PASSWORD) {
    return { username: process.env.AETHERIS_E2E_USERNAME, password: process.env.AETHERIS_E2E_PASSWORD }
  }
  const file = path.join(root, 'configs', 'security', 'private', 'e2e-learner.env')
  if (!fs.existsSync(file)) {
    throw new Error('缺少测试账号：设置 AETHERIS_E2E_USERNAME/AETHERIS_E2E_PASSWORD 或提供 configs/security/private/e2e-learner.env')
  }
  const values = Object.fromEntries(fs.readFileSync(file, 'utf8').split(/\r?\n/)
    .filter((line) => line.includes('='))
    .map((line) => {
      const index = line.indexOf('=')
      return [line.slice(0, index), line.slice(index + 1)]
    }))
  return { username: values.E2E_LEARNER_USERNAME, password: values.E2E_LEARNER_PASSWORD }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function waitFor(fn, timeout = 25000, interval = 300) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    try { if (await fn()) return true } catch { /* retry */ }
    await sleep(interval)
  }
  return false
}

async function runOnce(attempt) {
  const port = 9500 + Math.floor(Math.random() * 300)
  const gmv = process.env.AETHERIS_SMOKE_GMV === '1'
  const textbook = process.env.AETHERIS_SMOKE_TEXTBOOK
  if ((gmv || textbook) && (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(origin).hostname)
    || process.env.AETHERIS_E2E_USERNAME || process.env.AETHERIS_E2E_PASSWORD)) {
    throw new Error('成交日报和教材写入测试仅支持本地预览和专用 e2e-learner 测试账号')
  }
  const credentials = readCredentials()
  if (!fs.existsSync(chromePath)) throw new Error(`Chrome 不存在：${chromePath}`)
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'aetheris-smoke-'))
  const chrome = spawn(chromePath, ['--headless=new', '--disable-gpu', `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--window-size=1440,900',
    'about:blank'], { stdio: 'ignore' })

  let ws
  for (let i = 0; i < 80; i++) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`)
      if (response.ok) { ws = new WebSocket((await response.json()).webSocketDebuggerUrl); break }
    } catch { /* not ready */ }
    await sleep(250)
  }
  if (!ws) { chrome.kill(); throw new Error('Chrome DevTools 端点不可达') }
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve); ws.addEventListener('error', reject) })

  const pending = new Map()
  const consoleErrors = []
  let nextId = 1
  let sessionId
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data)
    if (message.method === 'Runtime.exceptionThrown') {
      consoleErrors.push(String(message.params?.exceptionDetails?.text ?? 'exception').slice(0, 160))
    }
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id)
      pending.delete(message.id)
      message.error ? reject(new Error(JSON.stringify(message.error))) : resolve(message.result)
    }
  })
  function send(method, params = {}, session = sessionId) {
    const id = nextId++
    const payload = { id, method, params }
    if (session) payload.sessionId = session
    ws.send(JSON.stringify(payload))
    return new Promise((resolve, reject) => pending.set(id, { resolve, reject }))
  }

  const { targetId } = await send('Target.createTarget', { url: 'about:blank' })
  sessionId = (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })

  async function evalJs(expression) {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (result.exceptionDetails) throw new Error('页面脚本失败：' + JSON.stringify(result.exceptionDetails).slice(0, 200))
    return result.result.value
  }
  async function navReady() {
    return waitFor(async () => (await evalJs('document.querySelectorAll(".topnav-item-label").length')) > 0, 30000, 400)
  }
  async function gotoReady(url, settle = 2200) {
    await send('Page.navigate', { url })
    await waitFor(async () => (await evalJs('document.readyState')) === 'complete', 25000, 200)
    if (!url.endsWith('/login')) await navReady()
    await sleep(settle)
  }
  async function capture(file) {
    if (!screenshotDir) return
    await sleep(600)
    const shot = await send('Page.captureScreenshot', { format: 'png' })
    fs.mkdirSync(screenshotDir, { recursive: true })
    fs.writeFileSync(path.join(screenshotDir, file), Buffer.from(shot.data, 'base64'))
  }
  async function hasRobot(selector) {
    return evalJs(`(() => {
      const container = document.querySelector(${JSON.stringify(selector)})
      const icon = container?.querySelector('.anticon-robot svg')
      return !!icon && icon.getBoundingClientRect().width > 0 && !container.querySelector('img')
    })()`)
  }
  async function narrowPreview(name) {
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false })
    try {
      // Wait for layout and responsive components before measuring the app's scroll container.
      await evalJs('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))')
      if (name.startsWith('work-order-')) {
        await evalJs(`document.querySelector('.course-case').scrollIntoView({block:'start', behavior:'instant'})`)
      }
      const fits = await evalJs(`['.app-content', '.route-stage'].every(selector => {
        const el = document.querySelector(selector)
        return el && el.clientWidth > 0 && el.scrollWidth <= el.clientWidth + 1
      })`)
      if (name === 'home-learning-overview') checks.mobileRobot = await hasRobot('.topnav-logo--expert')
      if (name === 'course-entry') {
        const closed = await evalJs(`document.querySelector('#course-outline-content')?.offsetHeight === 0`)
        await evalJs(`document.querySelector('.course-outline-toggle').click()`)
        const expanded = await waitFor(() => evalJs(`document.querySelector('#course-outline-content')?.offsetHeight > 0
          && document.querySelector('.course-outline-toggle').getAttribute('aria-expanded') === 'true'`), 3000, 100)
        await evalJs(`document.querySelector('.course-outline-toggle').click()`)
        checks.mobileOutline = closed && expanded && await waitFor(() => evalJs(`
          document.querySelector('#course-outline-content')?.offsetHeight === 0
          && document.querySelector('.course-reading h2').getBoundingClientRect().top < innerHeight`), 3000, 100)
      }
      await capture(name + '-mobile.png')
      return fits
    } finally {
      await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
    }
  }

  const checks = {}
  try {
    await gotoReady(`${origin}/login`, 1200)
    await evalJs(`(() => {
      const set = (el, value) => { const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; setter.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })) }
      const inputs = [...document.querySelectorAll('input')]
      set(inputs[0], ${JSON.stringify(credentials.username)})
      inputs[1].focus()
    })()`)
    await send('Input.insertText', { text: credentials.password })
    await evalJs(`(() => { [...document.querySelectorAll('button')].find((button) => button.textContent.includes('进入工作空间')).click() })()`)
    checks.loggedIn = await waitFor(async () => !(await evalJs('location.pathname')).startsWith('/login'), 20000, 300)
    checks.shellReady = await navReady()
    const context = { origin, checks, evalJs, waitFor, capture, gotoReady, narrowPreview, send, profile }
    if (textbook === 'only') {
      await runCourseSmoke(context)
      return report()
    }

    const labels = await evalJs(`[...new Set([...document.querySelectorAll('.topnav-item-label')].map((el) => el.textContent.trim()))]`)
    const expected = ['学习中心', '实战项目', '我的求职']
    checks.learnerNavigation = labels.length === expected.length && expected.every((label) => labels.includes(label))
    checks.navigationLabels = labels

    checks.homeOverview = await waitFor(async () => (await evalJs('location.pathname')) === '/learning/overview', 20000, 300)
    checks.overviewFirst = await waitFor(async () =>
      (await evalJs(`document.querySelector('.subnav-tabs .subnav-item')?.textContent?.trim()`)) === '学习首页', 20000, 400)
    checks.learningOverview = await waitFor(async () =>
      await evalJs(`document.body.innerText.includes('已完成任务')
        && !!document.querySelector('.learning-reading h3')
        && !!document.querySelector('.learning-practice h3')
        && [...document.querySelectorAll('.learning-overview-metrics dd')].every(el => el.innerText !== '—')`), 20000, 400)
    checks.roleProject = await waitFor(async () => await evalJs(`!!document.querySelector('[aria-label="岗位推荐项目"] h3')`), 8000)
    checks.navRobot = await hasRobot('.topnav-logo--expert')
      && await evalJs(`document.querySelector('.topnav-logo--expert').title === '打开平台服务专家'`)
    checks.homeInterview = await evalJs(`[...document.querySelectorAll('button')].some(el => el.innerText.trim() === '模拟面试')`)
    checks.homeNarrow = await narrowPreview('home-learning-overview')
    if (screenshotDir) {
      try {
        await sleep(1200)
        await capture('home-learning-overview.png')
        checks.homeScreenshot = true
      } catch {
        checks.homeScreenshot = false
      }
    }

    const firstPath = await evalJs(`document.querySelector('.learning-path-list [aria-pressed="true"] .learning-path-name')?.innerText`)
    const otherPath = await evalJs(`document.querySelector('.learning-path-list [aria-pressed="false"] .learning-path-name')?.innerText`)
    async function selectPath(title) {
      const clicked = await evalJs(`(() => {
        const item = [...document.querySelectorAll('.learning-path-name')].find(el => el.innerText === ${JSON.stringify(title)})
        if (!item) return false
        item.closest('button').click()
        return true
      })()`)
      return clicked && waitFor(async () => await evalJs(`
        document.querySelector('.learning-practice-path')?.innerText === ${JSON.stringify(title)}
        && document.querySelector('.learning-path-list [aria-pressed="true"] .learning-path-name')?.innerText === ${JSON.stringify(title)}
      `), 8000)
    }
    if (firstPath && otherPath) {
      const firstReading = await evalJs(`document.querySelector('[aria-label="教材进度"] h2')?.innerText`)
      const firstProject = await evalJs(`document.querySelector('[aria-label="岗位推荐项目"] h3')?.innerText`)
      checks.pathSwitch = await selectPath(otherPath)
      checks.readingSwitch = await waitFor(async () => await evalJs(`
        !!document.querySelector('[aria-label="教材进度"] h3')
          && document.querySelector('[aria-label="教材进度"] h2').innerText !== ${JSON.stringify(firstReading)}
      `), 8000)
      checks.projectSwitch = await waitFor(async () => await evalJs(`
        !!document.querySelector('[aria-label="岗位推荐项目"] h3')
          && document.querySelector('[aria-label="岗位推荐项目"] h3').innerText !== ${JSON.stringify(firstProject)}
      `), 8000)
      checks.pathRestore = await selectPath(firstPath)
    }

    // The course root displays the first chapter without changing the last-read chapter.
    await gotoReady(`${origin}/learning/course`, 500)
    checks.course = await waitFor(async () => await evalJs(`
      !!document.querySelector('.course-outline a[aria-current="page"]')
      && !!document.querySelector('.course-reading pre')
      && !!document.querySelector('.course-practice-list a[href*="?lesson="]')
      && !document.body.innerText.includes('暂时无法读取教材进度')
    `), 12000)
    if (checks.course) {
      await capture('learning-course.png')
      checks.courseNarrow = await narrowPreview('learning-course')
      const exercise = await evalJs(`(() => {
        const link = document.querySelector('.course-practice-list a[href*="?lesson="]')
        const title = link.closest('li').querySelector('strong').innerText
        link.click()
        return title
      })()`)
      checks.courseLab = await waitFor(async () => await evalJs(`
        document.querySelector('h1')?.innerText === ${JSON.stringify(exercise)}
        && !!document.querySelector('[aria-label="SQL 工作区"] textarea')
        && document.body.innerText.includes('返回课程章节')
      `), 12000)
      if (checks.courseLab) {
        checks.labBrief = await evalJs(`!!document.querySelector('.learn-check') && !!document.querySelector('.learn-notes')`)
        await capture('learning-workspace.png')
        checks.labNarrow = await narrowPreview('learning-workspace')
      }
    }

    await gotoReady(`${origin}/workbench`, 1200)
    checks.legacyWorkbenchRedirect = await waitFor(async () => (await evalJs('location.pathname')) === '/learning/overview', 20000, 300)

    await gotoReady(`${origin}/learning`)
    checks.learningCenter = await waitFor(async () => await evalJs(`
      document.querySelector('h1')?.innerText === '岗位实训'
        && !!document.querySelector('.learn-lab .learn-lab-summary')
        && !!document.querySelector('.learn-electives a')
        && !document.querySelector('a[href="/learning/tasks"]')
    `), 12000)
    if (checks.learningCenter) {
      await capture('role-practice.png')
      checks.roleNarrow = await narrowPreview('role-practice')
      await evalJs(`document.querySelector('.learn-electives a')?.click()`)
      checks.elective = await waitFor(async () => await evalJs(`
        location.pathname.startsWith('/learning/labs/') && document.body.innerText.includes('跨岗位选练')
          && document.body.innerText.includes('返回岗位实训')`), 8000)
    }
    await gotoReady(`${origin}/learning/tasks`)
    checks.oldTasksRedirect = await waitFor(async () => await evalJs(`location.pathname === '/learning'
      && document.querySelectorAll('.learn-lab').length > 0`), 12000)
    await gotoReady(`${origin}/learning/projects`)
    checks.projectsBound = await waitFor(async () => {
      const text = await evalJs('document.body.innerText')
      return text.includes('实战项目') && (await evalJs('document.querySelectorAll(".learn-project").length')) > 0
    }, 20000, 400)
    try {
      await evalJs(`document.querySelector('.learn-project')?.scrollIntoView({ block: 'center' })`)
      await sleep(800)
      await capture('learning-projects.png')
    } catch { /* 截图失败不影响冒烟结论 */ }

    const projects = await evalJs(`[...document.querySelectorAll('.learn-project')].map(link => ({
      path: link.pathname, count: link.querySelector('.learn-project-meta').innerText.split(' ')[0]
    }))`)
    // The detail API returns lab rows, while counts come from the separate list API.
    checks.projectCounts = projects.length > 0
    for (const { path, count } of projects) {
      await evalJs(`[...document.querySelectorAll('.learn-project')].find(el => el.pathname === ${JSON.stringify(path)})?.click()`)
      if (!await waitFor(async () => await evalJs(`
        location.pathname === ${JSON.stringify(path)} && !!document.querySelector('.project-exercises')
        && document.body.innerText.includes('练习通过 ' + ${JSON.stringify(count)})`), 6000)) {
        checks.projectCounts = false
        break
      }
      await evalJs(`[...document.querySelectorAll('button')].find(el => el.innerText.includes('返回实战项目'))?.click()`)
      if (!await waitFor(async () => await evalJs(`!!document.querySelector('.learn-project')`), 6000)) {
        checks.projectCounts = false
        break
      }
    }
    await evalJs(`document.querySelector('.learn-project[href="/learning/projects/proj-gmv"]')?.click()`)
    checks.projectHandover = await waitFor(async () => await evalJs(`
      document.querySelectorAll('.project-handover textarea').length === 3
        && document.querySelectorAll('.project-exercises .ant-list-item').length === 3
        && document.body.innerText.includes('旧日报')`), 10000)
    if (checks.projectHandover) {
      checks.projectOrder = await evalJs(`document.querySelector('.project-exercises .ant-list-item')?.innerText.includes('清洗指定日期的订单')`)
      await capture('project-handover.png')
      checks.projectNarrow = await narrowPreview('project-handover')
      await evalJs(`document.querySelector('.project-reconcile summary')?.click()`)
      checks.amountCheck = await evalJs(`(() => {
        const inputs = document.querySelectorAll('.project-amounts input')
        if (inputs.length !== 4) return false
        inputs.forEach((field, i) => {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, ['25.6', '25.6', '22.4', '3.2'][i])
          field.dispatchEvent(new Event('input', { bubbles: true }))
        })
        return true
      })()`) && await waitFor(async () => await evalJs(`
        /两处加总都对得上|与首批旧日报不符/.test(document.querySelector('.project-reconcile [aria-live]')?.innerText)`), 5000)
      // Only an isolated tab-local draft. No exercise is submitted or graded.
      await evalJs(`(() => {
        const field = document.querySelector('.project-handover textarea')
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, '核对门店合计与日报')
        field.dispatchEvent(new Event('input', { bubbles: true }))
        document.querySelector('.project-exercises .ant-list-item button')?.click()
      })()`)
      checks.projectLab = await waitFor(async () => await evalJs(`
        location.search.includes('project=proj-gmv') && document.body.innerText.includes('返回实战项目')
          && !!document.querySelector('.learn-check')`), 8000)
      if (checks.projectLab) {
        await evalJs(`[...document.querySelectorAll('button')].find(el => el.innerText.includes('返回实战项目'))?.click()`)
        checks.draftRestored = await waitFor(async () => await evalJs(`
          document.querySelector('.project-handover textarea')?.value === '核对门店合计与日报'
            && document.querySelector('.project-reconcile [aria-live]')?.innerText.includes('差额为 3.20 元')`), 8000)
      }
    }

    if (gmv) await runGmvSmoke(context)
    await checkLesson(context)
    if (textbook === '1') await runCourseSmoke(context)
    await gotoReady(`${origin}/learning/portfolio`)
    checks.careerPortfolio = await waitFor(async () => (await evalJs('document.body.innerText')).includes('完成进度'), 20000, 400)
    if (textbook === '1' && gmv) await runCareerSmoke(context)
    await gotoReady(`${origin}/learning/interview`)
    checks.interviewRoom = await waitFor(async () => (await evalJs('document.body.innerText')).includes('开始面试'), 20000, 400)
    checks.interviewRobot = await hasRobot('.interview-video')
      && await evalJs(`document.querySelector('.interview-video-caption')?.innerText.trim() === '等待开始'`)
    if (checks.interviewRoom) {
      await capture('interview-robot.png')
      checks.interviewNarrow = await narrowPreview('interview-robot')
      // The first question uses bundled audio. Do not record or submit an answer.
      const start = await evalJs(`(() => {
        const rect = document.querySelector('.interview-start button').getBoundingClientRect()
        return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
      })()`)
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...start, button: 'left', clickCount: 1 })
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...start, button: 'left', clickCount: 1 })
      checks.interviewQuestion = await waitFor(async () => await evalJs(`
        !!document.querySelector('.expert-interview-question')
        && !!document.querySelector('textarea[aria-label="面试回答"]')
      `), 8000)
      if (checks.interviewQuestion) {
        if (process.env.AETHERIS_SMOKE_INTERVIEW_VOICE === '1') {
          checks.interviewVoice = await waitFor(async () => await evalJs(`
            !!document.querySelector('.interview-video [data-speaking="true"]')
            && [...document.querySelectorAll('.interview-answer-actions button')].some(el =>
              el.innerText.includes('语音作答') && !el.disabled)
          `), 4500, 100)
        }
        await capture('interview-question.png')
        await evalJs(`document.querySelector('.interview-session-heading button')?.click()`)
        checks.interviewExit = await waitFor(async () => await evalJs(`!!document.querySelector('.interview-start')`), 5000)
      }
    }

    checks.expertDrawer = await evalJs(`(() => { const button = document.querySelector('button[aria-label="打开平台服务专家"]'); if (!button) return false; button.click(); return true })()`)
      && await waitFor(async () => (await evalJs('document.body.innerText')).includes('平台服务专家'), 8000)
    checks.drawerRobot = await hasRobot('.expert-teacher-header')
      && await evalJs(`!!document.querySelector('textarea[aria-label="向平台服务专家提问"]')`)
    await capture('expert-robot.png')
  } finally {
    try { await send('Target.closeTarget', { targetId }, undefined) } catch { /* ignore */ }
    ws.close()
    chrome.kill()
  }

  return report()

  function report() {
    const failures = Object.entries(checks).filter(([, value]) => value === false).map(([key]) => key)
    return { ok: failures.length === 0, failures, checks, consoleErrors: consoleErrors.slice(0, 10), attempt }
  }
}

// 本机浏览器启动与首屏加载偶发失败（近几轮出现过 3 次），失败后换新实例重试一次。
async function main() {
  const retries = []
  let report = { ok: false, failures: ['not-run'], attempt: 0 }
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      report = await runOnce(attempt)
    } catch (error) {
      report = { ok: false, failures: ['exception'], attempt, error: String(error?.message ?? error).slice(0, 200) }
    }
    if (report.ok) break
    if (attempt < 2) {
      retries.push({ attempt, failures: report.failures, error: report.error })
      await sleep(1500)
    }
  }
  console.log(JSON.stringify({ ...report, retries }, null, 2))
  if (!report.ok) process.exit(1)
}

main().catch((error) => {
  console.error('learning smoke failed: ' + String(error.message ?? error))
  process.exit(1)
})
