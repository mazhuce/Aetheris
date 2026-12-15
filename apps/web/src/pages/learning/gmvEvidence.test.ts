import { describe, expect, it } from 'vitest'
import { buildGmvEvidence } from './gmvEvidence'
import { publishedWorkspace } from './gmvTestFixture'

describe('成交日报发布证据', () => {
  it('允许调换行序，禁止把金额挪到另一家店，即使总额相同', () => {
    const state = publishedWorkspace(false)
    state.stages.clean!.result.rows.push([state.dt, '19', 'D', '3.10'])
    const stores = state.stages.store!.result.rows
    stores.unshift([state.dt, 'D', '1', '3.10'])
    for (const daily of [state.stages.daily!, state.published!]) daily.result.rows[0] = [state.dt, '2', '8.00']
    expect(buildGmvEvidence(state)).toMatchObject({ amount: '8.00', orderCount: 2, storeCount: 2 })
    stores[0][3] = '3.09'
    stores[1][3] = '4.91'
    expect(buildGmvEvidence(state)).toBeUndefined()
  })

  it('预览、过期、缺行、版本号不一致或金额精度有误时不生成简历数据', () => {
    const state = publishedWorkspace(true)
    expect(buildGmvEvidence({ ...state, published: undefined })).toBeUndefined()
    expect(buildGmvEvidence({ ...state, revision: state.revision + 1 })).toBeUndefined()
    expect(buildGmvEvidence({ ...state, published: { ...state.published!, stale: true } })).toBeUndefined()
    state.stages.clean!.result.truncated = true
    expect(buildGmvEvidence(state)).toBeUndefined()
    state.stages.clean!.result.truncated = false
    state.stages.store!.result.rows[0][3] = '14.701'
    expect(buildGmvEvidence(state)).toBeUndefined()
  })
})
