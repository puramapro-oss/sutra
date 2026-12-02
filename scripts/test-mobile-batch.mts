import assert from 'node:assert/strict'
import test, { mock } from 'node:test'
import { readBatchReceipt, submitBatchTopics } from '../mobile/lib/batch.ts'

const owner = '20000000-0000-4000-8000-000000000001'
const job = '20000000-0000-4000-8000-000000000002'
const video = '20000000-0000-4000-8000-000000000003'
const other = '20000000-0000-4000-8000-000000000004'
let cookieReads = 0
mock.module('../src/lib/supabase-server.ts', { namedExports: {
  createServerClient: async () => {
    cookieReads++
    return { auth: { getUser: async () => ({ data: { user: { id: other } }, error: null }) } }
  },
} })
const { videoRequestUser } = await import('../src/lib/video-request-user.ts')
process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://auth.fixture.invalid'
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'public-fixture'
process.env.NEXT_PUBLIC_APP_SCHEMA = 'sutra'

test('existing cookie requests retain their verified account', async () => {
  const user = await videoRequestUser(new Request('https://sutra.invalid/api/create'))
  assert.equal(user?.id, other)
})

for (const scenario of ['active', 'revoked', 'banned', 'foreign', 'missing', 'auth-refused', 'profile-unavailable']) {
  test('Supabase native identity and account access: ' + scenario, async () => {
    const calls: string[] = []
    const previousCookieReads = cookieReads
    const token = 'native-fixture'
    const intercept = mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init)
      const url = new URL(req.url)
      assert.equal(url.origin, 'https://auth.fixture.invalid')
      assert.equal(req.headers.get('authorization'), 'Bearer ' + token)
      assert.equal(req.headers.get('apikey'), 'public-fixture')
      calls.push(url.pathname)
      if (url.pathname === '/auth/v1/user') {
        if (scenario === 'auth-refused') return Response.json({ message: 'Invalid token' }, { status: 401 })
        return Response.json({ id: owner, aud: 'authenticated', role: 'authenticated' })
      }
      assert.equal(url.pathname, '/rest/v1/profiles')
      assert.equal(req.headers.get('accept-profile'), 'sutra')
      assert.equal(url.searchParams.get('id'), 'eq.' + owner)
      if (scenario === 'profile-unavailable') return Response.json({ message: 'denied' }, { status: 403 })
      return Response.json(scenario === 'missing' ? [] : [{
        id: scenario === 'foreign' ? other : owner,
        access_revoked_at: scenario === 'revoked' ? '2026-01-01' : null,
        subscription_status: scenario === 'banned' ? 'banned' : 'active',
      }])
    })
    try {
      const user = await videoRequestUser(new Request('https://sutra.invalid/api/create', {
        headers: { authorization: 'Bearer ' + token, cookie: 'synthetic=another-user' },
      }))
      assert.equal(user?.id ?? null, scenario === 'active' ? owner : null)
      assert.equal(cookieReads, previousCookieReads)
      assert.deepEqual(calls, scenario === 'auth-refused' ? ['/auth/v1/user'] : ['/auth/v1/user', '/rest/v1/profiles'])
    } finally { intercept.mock.restore() }
  })
}

test('malformed explicit credential cannot fall back to a cookie', async () => {
  const previous = cookieReads
  for (const value of ['Basic fixture', 'Bearer one two', 'Bearer one,Bearer two']) {
    assert.equal(await videoRequestUser(new Request('https://sutra.invalid/api/create', { headers: { authorization: value } })), null)
  }
  assert.equal(cookieReads, previous)
})

test('native receipts distinguish reserved IDs, final media, refusals and inconsistent status', () => {
  for (const [receipt, expected] of [
    [{ status: 'queued', jobId: job, videoId: video, success: false }, 'queued'],
    [{ status: 'processing', jobId: job, videoId: video }, 'processing'],
    [{ success: true, jobId: job, video: { id: video } }, 'done'],
    [{ status: 'done', jobId: job, videoId: video }, 'done'],
    [{ status: 'failed', jobId: job, videoId: video }, 'failed'],
    [{ success: false, status: 'done', jobId: job, videoId: video }, 'unconfirmed'],
    [{ success: true, status: 'queued', jobId: job }, 'unconfirmed'],
    [{ success: true, jobId: job }, 'unconfirmed'],
    [{ status: 'done', jobId: other, videoId: video }, 'unconfirmed'],
  ] as const) assert.equal(readBatchReceipt('Sujet', receipt, job).status, expected)
})

test('after a lost reply, keep earlier receipts, stop and never replay', async () => {
  const calls: string[] = []
  const results = await submitBatchTopics(['Premier', 'Second', 'Dernier'], async topic => {
    calls.push(topic)
    if (topic === 'Second') throw new Error('fixture interruption')
    return { success: true, jobId: job, video: { id: video } }
  })
  assert.deepEqual(calls, ['Premier', 'Second'])
  assert.deepEqual(results.map(row => row.status), ['done', 'unconfirmed', 'unsent'])
})

test('the status route filters by the native token owner even when a different cookie is attached', async () => {
  const filters: Record<string, string> = {}
  const query = { select: () => query, eq: (name: string, value: string) => { filters[name] = value; return query }, maybeSingle: async () => ({
    data: filters.user_id === owner && filters.id === job ? { id: job, status: 'done', video_id: video, kind: 'create' } : null,
    error: null,
  }) }
  const database = mock.module('../src/lib/supabase.ts', { namedExports: {
    createServiceClient: () => ({ from: (name: string) => { assert.equal(name, 'video_jobs'); return query } }),
  } })
  const tokenOwner = new Map([['Bearer owner-fixture', owner], ['Bearer other-fixture', other]])
  const identity = mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init), url = new URL(req.url)
    assert.equal(url.origin, 'https://auth.fixture.invalid')
    const user = tokenOwner.get(req.headers.get('authorization') ?? '')
    if (!user) return Response.json({ message: 'Invalid token' }, { status: 401 })
    if (url.pathname === '/auth/v1/user') return Response.json({ id: user })
    assert.equal(url.pathname, '/rest/v1/profiles')
    return Response.json([{ id: user, subscription_status: 'active', access_revoked_at: null }])
  })
  try {
    const { GET } = await import('../src/app/api/video/status/[jobId]/route.ts')
    const status = (token: string) => GET(new Request('https://sutra.invalid/api/video/status/' + job, {
      headers: { authorization: 'Bearer ' + token, cookie: 'synthetic=another-user' },
    }), { params: Promise.resolve({ jobId: job }) })
    const received = await status('owner-fixture')
    assert.equal(received.status, 200)
    assert.deepEqual(filters, { id: job, user_id: owner })
    assert.equal(readBatchReceipt('Sujet', await received.json(), job).status, 'done')
    assert.equal((await status('other-fixture')).status, 404)
    assert.deepEqual(filters, { id: job, user_id: other })
    const previous = cookieReads
    assert.equal((await status('invalid-fixture')).status, 401)
    assert.equal(cookieReads, previous)
  } finally { identity.mock.restore(); database.restore() }
})

test('the mobile transport does not send a batch row using a replacement account', async () => {
  let currentUser = owner
  const nativeSession = mock.module('../mobile/lib/supabase.ts', { namedExports: {
    supabase: { auth: { getSession: async () => ({ data: { session: {
      access_token: 'native-transport-fixture', user: { id: currentUser },
    } } }) } },
  } })
  const calls: string[] = []
  process.env.EXPO_PUBLIC_API_URL = 'https://sutra.fixture.invalid'
  const transport = mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init)
    assert.equal(req.url, 'https://sutra.fixture.invalid/api/create')
    assert.equal(req.headers.get('authorization'), 'Bearer native-transport-fixture')
    const { topic } = await req.json() as { topic: string }
    calls.push(topic)
    currentUser = other
    return Response.json({ status: 'queued', jobId: job, videoId: video, success: false }, { status: 202 })
  })
  try {
    const { apiFetch } = await import('../mobile/lib/api.ts')
    const results = await submitBatchTopics(['Premier', 'Second', 'Dernier'], topic =>
      apiFetch('/api/create', { method: 'POST', body: { topic }, expectedUserId: owner }))
    assert.deepEqual(calls, ['Premier'])
    assert.deepEqual(results.map(row => row.status), ['queued', 'unsent', 'unsent'])
  } finally { transport.mock.restore(); nativeSession.restore() }
})
