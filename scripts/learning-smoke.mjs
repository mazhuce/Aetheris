#!/usr/bin/env node
// Read-only learner smoke: login, learner IA, learning center, career page,
// expert drawer. Credentials come from AETHERIS_E2E_* env vars or the
// git-ignored configs/security/private/e2e-learner.env; never printed.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const origin = process.env.AETHERIS_WEB_ORIGIN ?? 'http://127.0.0.1:5173'
const chromePath = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const screenshotDir = process.env.AETHERIS_SMOKE_OUTPUT
const port = 9500 + Math.floor(Math.random() * 300)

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

    const labels = await evalJs(`[...new Set([...document.querySelectorAll('.topnav-item-label')].map((el) => el.textContent.trim()))]`)
    const expected = ['学习中心', '项目实训', '我的求职']
    checks.learnerNavigation = labels.length === expected.length && expected.every((label) => labels.includes(label))
    checks.navigationLabels = labels

    checks.homeOverview = await waitFor(async () => (await evalJs('location.pathname')) === '/learning/overview', 20000, 300)
    checks.overviewFirst = await waitFor(async () =>
      (await evalJs(`document.querySelector('.subnav-tabs .subnav-item')?.textContent?.trim()`)) === '学习首页', 20000, 400)
    checks.learningOverview = await waitFor(async () =>
      (await evalJs('document.body.innerText')).includes('已完成任务'), 20000, 400)
    if (screenshotDir) {
      try {
        await sleep(1200)
        await capture('home-learning-overview.png')
        checks.homeScreenshot = true
      } catch {
        checks.homeScreenshot = false
      }
    }

    await gotoReady(`${origin}/workbench`, 1200)
    checks.legacyWorkbenchRedirect = await waitFor(async () => (await evalJs('location.pathname')) === '/learning/overview', 20000, 300)

    await gotoReady(`${origin}/learning`)
    checks.learningCenter = await waitFor(async () => (await evalJs('document.body.innerText')).includes('岗位路径'), 20000, 400)
    await gotoReady(`${origin}/learning/tasks`)
    checks.taskCenter = await waitFor(async () => (await evalJs('document.querySelectorAll(".learn-lab").length')) > 0, 20000, 400)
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

    await gotoReady(`${origin}/learning/portfolio`)
    checks.careerPortfolio = await waitFor(async () => (await evalJs('document.body.innerText')).includes('完成进度'), 20000, 400)
    await gotoReady(`${origin}/learning/interview`)
    checks.interviewRoom = await waitFor(async () => (await evalJs('document.body.innerText')).includes('开始面试'), 20000, 400)

    checks.expertDrawer = await evalJs(`(() => { const button = document.querySelector('button[aria-label="打开平台服务专家"]'); if (!button) return false; button.click(); return true })()`)
      && await waitFor(async () => (await evalJs('document.body.innerText')).includes('平台服务专家'), 8000)
  } finally {
    try { await send('Target.closeTarget', { targetId }, undefined) } catch { /* ignore */ }
    ws.close()
    chrome.kill()
  }

  const failures = Object.entries(checks).filter(([, value]) => value === false).map(([key]) => key)
  return { ok: failures.length === 0, failures, checks, consoleErrors: consoleErrors.slice(0, 10), attempt }
}

// 本机浏览器启动与首屏加载偶发失败（近几轮出现过 3 次），失败后换新实例重试一次。
async function main() {
  let report = { ok: false, failures: ['not-run'], attempt: 0 }
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      report = await runOnce(attempt)
    } catch (error) {
      report = { ok: false, failures: ['exception'], attempt, error: String(error?.message ?? error).slice(0, 200) }
    }
    if (report.ok) break
    if (attempt < 2) await sleep(1500)
  }
  console.log(JSON.stringify(report, null, 2))
  if (!report.ok) process.exit(1)
}

main().catch((error) => {
  console.error('learning smoke failed: ' + String(error.message ?? error))
  process.exit(1)
})
