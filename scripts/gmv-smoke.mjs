import fs from 'node:fs'
import path from 'node:path'

// Local end-to-end learner only. This exercises the visible UI, including revision checks on save.
const queries = {
  clean: `WITH latest AS (
  SELECT *, ROW_NUMBER() OVER (PARTITION BY order_id ORDER BY updated_at DESC) AS rn
  FROM gmv_raw
)
SELECT dt, order_id, shop_id, quantity * unit_price AS amount
FROM latest
WHERE rn = 1 AND NOT is_deleted AND quantity > 0`,
  store: `SELECT dt, shop_id, COUNT(*) AS order_count, SUM(amount) AS gmv
FROM gmv_clean
GROUP BY dt, shop_id`,
  daily: `SELECT dt, SUM(order_count) AS order_count, SUM(gmv) AS gmv
FROM gmv_store
GROUP BY dt`
}

export async function runGmvSmoke({ origin, checks, evalJs, waitFor, capture, gotoReady, narrowPreview, send, profile }) {
  const test = (expression, wait = 9000) => waitFor(() => evalJs(expression), wait, 200)
  async function expectPage(condition, label) {
    if (await test(condition)) return
    await capture('gmv-failure.png')
    const feedback = await evalJs(`document.querySelector('.gmv-result-bar, .ant-alert, .ant-result')?.innerText`)
    throw new Error(label + ' · ' + (feedback ?? '未找到预期页面'))
  }
  const find = (label, scope = '.gmv-workspace') =>
    `[...document.querySelectorAll(${JSON.stringify(scope)} + ' :is(button, a)')].find(el =>
      el.textContent.replace(/\\s/g, '') === ${JSON.stringify(label)} && !el.disabled)`
  async function click(label, scope) {
    const match = find(label, scope)
    await expectPage('!!' + match, '无法点击' + label)
    await evalJs(match + '.click()')
  }
  const field = `document.querySelector('.gmv-workspace .sql-editor-area textarea')`
  async function edit(sql) {
    await evalJs(`(() => {
      const field = ${field}
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, ${JSON.stringify(sql)})
      field.dispatchEvent(new Event('input', {bubbles:true}))
    })()`)
  }
  const current = `document.querySelector('.gmv-steps [aria-current="step"] strong')?.innerText`
  const steps = ['清洗订单', '汇总门店', '生成日报', '核对发布']
  const published = `document.body.innerText.includes('已模拟发布')`
  const late = `document.body.innerText.includes('已收到次日更正')`
  const atProject = `document.querySelector('.gmv-entry strong')?.innerText`
  await expectPage(atProject, '读取实训进度')
  await evalJs("document.querySelector('.gmv-entry button').click()")
  await expectPage(`location.pathname === '/development/training/gmv' && ${current}`, '进入数据工作区')
  checks.gmvTraining = await evalJs(`document.body.innerText.includes('数据工作区 · 实训')`)
  if (await evalJs(`${late} && ${published}`)) {
    await click('重新练习')
    await click('重新练习', '.ant-popconfirm')
    await expectPage(`!${late} && ${current} === '清洗订单'`, '重新练习')
  }
  // On retry, resume a partial run using the saved stage. No test database resets.
  async function develop(corrected) {
    const entries = Object.entries(queries)
    const index = steps.indexOf(await evalJs(current))
    if (index < 0) throw new Error('日报步骤不可识别')
    for (let i = index; i < entries.length; i++) {
      const [key, sql] = entries[i]
      await expectPage(`${current} === '${steps[i]}' && !!${field}`, '读取' + steps[i])
      if (i === 0 && !corrected) {
        await capture('gmv-workspace.png')
        checks.gmvNarrow = await narrowPreview('gmv-workspace')
        await edit('SELECT * FROM gmv_raw ORDER BY order_id, updated_at')
        await click('试跑')
        await expectPage(`document.querySelector('.gmv-result-bar [role=alert]')?.innerText && !document.querySelector('.gmv-result-bar button.ant-btn-primary')`, '错误试跑没有拦截')
        checks.gmvFeedback = true
        await gotoReady(origin + '/development/training/gmv', 300)
        await expectPage(`${field}?.value === 'SELECT * FROM gmv_raw ORDER BY order_id, updated_at' &&
          document.body.innerText.includes('草稿仅保存在本标签页')`, '刷新后草稿丢失')
        checks.gmvLocalDraft = true
      }
      if (corrected) {
        await expectPage(`${field}.value === ${JSON.stringify(sql)}`, '更正后没有恢复 SQL')
      } else await edit(sql)
      await click('校验并保存')
      await expectPage(`document.querySelector('.gmv-result-bar strong')?.innerText.includes('gmv_${key} 已保存')`, '未保存' + steps[i])
      if (i === 0 && !corrected) await capture('gmv-clean.png')
      await click('下一步·' + steps[i + 1])
      await expectPage(`${current} === '${steps[i + 1]}'`, '进入' + steps[i + 1])
      if (!i && !corrected) {
        await gotoReady(origin + '/development/training/gmv', 400)
        await expectPage(`${current} === '汇总门店' && document.body.innerText.includes('gmv_clean')`, '刷新后没有保留已生成的订单')
        checks.gmvResume = true
      }
    }
    const total = corrected ? '335.40' : '534.40'
    await expectPage(`[...document.querySelectorAll('.gmv-checks strong')].filter(el => el.textContent.includes('${total}')).length === 3`, '三层合计不一致')
    if (!corrected) {
      const pick = async (id) => evalJs(`document.querySelector('.gmv-review input[value="' + ${JSON.stringify(id)} + '"]')?.click()`)
      await pick('1002')
      checks.gmvUnchangedOrder = await test(`document.querySelector('.gmv-review [role=status]')?.innerText.includes('这笔两边金额相同')`)
      await pick('1001')
      checks.gmvDuplicateOrder = await test(`document.querySelector('.gmv-review [role=status]')?.innerText.includes('这笔解释了全部差额')`)
      await capture('gmv-order-review.png')
    }
    if (!await evalJs(published)) {
      await expectPage(`document.querySelector('.gmv-steps [aria-current="step"] small')?.innerText === '待发布'`, '待发布状态错误')
      await click('模拟发布日报')
    }
    await expectPage(published, '未得到发布记录')
    await capture(corrected ? 'gmv-corrected.png' : 'gmv-published.png')
  }
  if (!await evalJs(late)) {
    await develop(false)
    checks.gmvFirstPublish = true
    await click('接收次日更正')
    await expectPage(`${late} && ${current} === '清洗订单' &&
      document.querySelectorAll('.gmv-steps button:disabled').length === 3 &&
      document.body.innerText.includes('2026-08-02')`, '迟到更正未使旧表过期')
    checks.gmvStale = true
  }
  await develop(true)
  checks.gmvCorrectedPublish = true
  checks.gmvPublishedNarrow = await narrowPreview('gmv-corrected')
  await click('回项目写交接单')
  await expectPage(`${atProject} === '更正日报已发布' && document.querySelector('.gmv-delivery')?.innerText.includes('335.40 元')`, '发布结果未带回交接单')
  checks.gmvHandover = await evalJs(`document.querySelector('.project-handover textarea')?.value === '核对门店合计与日报'`)
  checks.gmvImpact = await evalJs(`document.querySelector('.gmv-impact')?.innerText.includes('订单 1001 · 门店 9001 · 398.00 元 → 199.00 元') === true`)
  checks.gmvWrongAmounts = await test(`document.querySelector('.project-reconcile [aria-live]')?.innerText.includes('与首批旧日报不符')`)
  await evalJs(`document.querySelectorAll('.project-amounts input').forEach((field, i) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, ['932.40','932.4','534.40','398'][i])
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })`)
  checks.gmvVerifiedAmounts = await test(`document.querySelector('.project-reconcile [aria-live]')?.innerText.includes('金额与工作区首批记录一致')`)
  await capture('gmv-delivery.png')
  const downloadPath = path.join(profile, 'project-export')
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath })
  await evalJs(`document.querySelector('.gmv-delivery input').click()`)
  await click('导出Markdown', '.project-handover')
  const file = path.join(downloadPath, 'handover-proj-gmv.md')
  checks.gmvFile = await waitFor(() => {
    const contents = fs.readFileSync(file, 'utf8')
    return ['旧日报 932.40 元', '金额与工作区首批记录一致', '534.40 元', '335.40 元', '减少 199.00 元', '订单 1001 · 门店 9001', '核对门店合计与日报',
      'FROM gmv_raw', 'FROM gmv_clean', 'FROM gmv_store'].every(value => contents.includes(value))
  }, 5500)
  await gotoReady(origin + '/learning/projects', 400)
  checks.gmvCatalog = await test(`document.querySelector('.learn-project[href="/learning/projects/proj-gmv"]')?.innerText.includes('更正日报已发布')`)
}

export async function checkLesson({ origin, checks, evalJs, waitFor, capture, gotoReady, narrowPreview, send }) {
  await gotoReady(origin + '/learning/course/warehouse', 500)
  checks.gmvDrills = await waitFor(() => evalJs("document.querySelectorAll('.course-drill').length === 5"), 7000)
  if (!checks.gmvDrills) return
  const item = "document.querySelector('.course-drill')"
  const result = `${item}.querySelector('.course-drill-result').innerText`
  await evalJs(`${item}.scrollIntoView({block:'center'}); ${item}.querySelectorAll('input')[0].click()`)
  checks.gmvDrillFeedback = await waitFor(() => evalJs(`${result}.includes('再想一想')`), 3000)
  await capture('gmv-lesson.png')
  await evalJs(`${item}.querySelectorAll('input')[1].click()`)
  checks.gmvDrillRetry = await waitFor(() => evalJs(`${result}.includes('答对了') &&
    document.querySelector('.course-drill-summary').innerText.includes('已答对 1 / 5 题')`), 3000)
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false })
  await evalJs(`new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => {
    ${item}.scrollIntoView({block:'center', behavior:'instant'}); done(true)
  })))`)
  checks.gmvLessonNarrow = await narrowPreview('gmv-lesson')
  if (process.env.AETHERIS_SMOKE_GMV !== '1') return

  // A learner starting in the textbook must be able to come back to this very chapter.
  await evalJs(`document.querySelector('a[href="/learning/projects/proj-gmv?lesson=warehouse"]')?.click()`)
  checks.gmvFromLesson = await waitFor(() => evalJs("!!document.querySelector('.gmv-entry strong')"), 7000)
  if (!checks.gmvFromLesson) return
  await evalJs("document.querySelector('.gmv-entry button').click()")
  checks.gmvReopened = await waitFor(() => evalJs(`location.pathname === '/development/training/gmv'
    && location.search.includes('lesson=warehouse') && document.querySelector('.gmv-workspace .gmv-impact')?.innerText.includes('减少 199.00 元')`), 7000)
  if (!checks.gmvReopened) return
  await evalJs(`document.querySelector('.gmv-workspace a[href="/learning/projects/proj-gmv?lesson=warehouse"]')?.click()`)
  checks.gmvReturnToProject = await waitFor(() => evalJs(`location.pathname === '/learning/projects/proj-gmv'
    && location.search.includes('lesson=warehouse') && !!document.querySelector('.gmv-entry strong')`), 7000)
  if (!checks.gmvReturnToProject) return
  await evalJs(`[...document.querySelectorAll('button')].find(el => el.innerText.includes('返回课程章节'))?.click()`)
  checks.gmvReturnToLesson = await waitFor(() => evalJs(`location.pathname === '/learning/course/warehouse'
    && document.querySelectorAll('.course-drill').length === 5`), 7000)
}
