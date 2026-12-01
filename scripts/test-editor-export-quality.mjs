import assert from 'node:assert/strict'
import { test } from 'node:test'
import { QUALITIES, planAtLeast } from '../src/lib/batch-utils.ts'
import { canUseQuality } from '../src/lib/editor-utils.ts'

const allowedByPlan = {
  free: ['720p'],
  starter: ['720p'],
  creator: ['720p', '1080p'],
  empire: ['720p', '1080p', '4k'],
  enterprise: ['720p', '1080p', '4k'],
  admin: ['720p', '1080p', '4k'],
}

for (const [plan, expected] of Object.entries(allowedByPlan)) {
  test(`export qualities for ${plan} in the editor and batch`, () => {
    for (const allows of [canUseQuality, planAtLeast]) {
      const available = QUALITIES.filter(q => allows(plan, q.minPlan))
      assert.deepEqual(available.map(q => q.value), expected)
    }
  })
}

test('unknown plans and requirements grant no access', () => {
  for (const allows of [canUseQuality, planAtLeast]) {
    assert.equal(allows('unrecognized', 'free'), false)
    assert.equal(allows('admin', 'unrecognized'), false)
    assert.equal(allows('unrecognized', 'unrecognized'), false)
  }
})
