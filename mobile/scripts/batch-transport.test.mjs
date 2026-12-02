import assert from 'node:assert/strict'
import test, { mock } from 'node:test'
import { registerHooks } from 'node:module'
import { submitBatchTopics } from '../lib/batch.ts'

const owner = '20000000-0000-4000-8000-000000000001'
const job = '20000000-0000-4000-8000-000000000002'
const video = '20000000-0000-4000-8000-000000000003'
const other = '20000000-0000-4000-8000-000000000004'

// Metro resolves this extensionless import. Map the same file for Node's native TS loader.
const api = new URL('../lib/api.ts', import.meta.url).href
const resolution = registerHooks({ resolve(specifier, context, next) {
  return next(specifier === './supabase' && context.parentURL === api ? './supabase.ts' : specifier, context)
} })
test.after(() => resolution.deregister())

test('the mobile transport does not send a batch row using a replacement account', async () => {
  let currentUser = owner
  const nativeSession = mock.module('../lib/supabase.ts', { namedExports: {
    supabase: { auth: { getSession: async () => ({ data: { session: {
      access_token: 'native-transport-fixture', user: { id: currentUser },
    } } }) } },
  } })
  const calls = []
  process.env.EXPO_PUBLIC_API_URL = 'https://sutra.fixture.invalid'
  const transport = mock.method(globalThis, 'fetch', async (input, init) => {
    const req = new Request(input, init)
    assert.equal(req.url, 'https://sutra.fixture.invalid/api/create')
    assert.equal(req.headers.get('authorization'), 'Bearer native-transport-fixture')
    const { topic } = await req.json()
    calls.push(topic)
    currentUser = other
    return Response.json({ status: 'queued', jobId: job, videoId: video, success: false }, { status: 202 })
  })
  try {
    const { apiFetch } = await import('../lib/api.ts')
    const results = await submitBatchTopics(['Premier', 'Second', 'Dernier'], topic =>
      apiFetch('/api/create', { method: 'POST', body: { topic }, expectedUserId: owner }))
    assert.deepEqual(calls, ['Premier'])
    assert.deepEqual(results.map(row => row.status), ['queued', 'unsent', 'unsent'])
  } finally { transport.mock.restore(); nativeSession.restore() }
})
