import test, { mock } from 'node:test'
import assert from 'node:assert/strict'

let serviceAccesses = 0
mock.module('../src/lib/supabase-server.ts', { namedExports: {
  createServerClient: async () => ({ auth: { getUser: async () => ({
    data: { user: { id: 'fixture', email: 'sutra@example.invalid' } }, error: null,
  }) } }),
} })
mock.module('../src/lib/supabase.ts', { namedExports: {
  createServiceClient: () => {
    serviceAccesses++
    throw new Error('La configuration Stripe doit être vérifiée avant tout accès métier.')
  },
} })

test('Stripe: import sans clé, refus à l’usage et réutilisation du client configuré', async (t) => {
  const original = process.env.STRIPE_SECRET_KEY
  t.after(() => {
    if (original === undefined) delete process.env.STRIPE_SECRET_KEY
    else process.env.STRIPE_SECRET_KEY = original
  })
  delete process.env.STRIPE_SECRET_KEY
  const { getStripe, createPortalSession } = await import('../src/lib/stripe.ts')
  const missingKey = { code: 'SUTRA_ENV_MISSING', varName: 'STRIPE_SECRET_KEY' }
  assert.throws(getStripe, missingKey)
  await assert.rejects(createPortalSession('cus_offline'), missingKey)
  process.env.STRIPE_SECRET_KEY = 'sk_test_offline'
  const first = getStripe()
  assert.equal(getStripe(), first)
  process.env.STRIPE_SECRET_KEY = 'sk_test_offline_rotated'
  assert.notEqual(getStripe(), first)
  process.env.STRIPE_SECRET_KEY = '  '
  assert.throws(getStripe, missingKey)
})

test('Stripe: les webhooks distinguent une configuration absente et une signature invalide', async (t) => {
  const names = ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'INTERNAL_WEBHOOK_SECRET'] as const
  const previous = names.map(name => process.env[name])
  t.after(() => {
    names.forEach((name, index) => {
      if (previous[index] === undefined) delete process.env[name]
      else process.env[name] = previous[index]
    })
  })
  delete process.env.STRIPE_SECRET_KEY
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_offline'
  process.env.INTERNAL_WEBHOOK_SECRET = 'internal-offline'
  const publicHook = await import('../src/app/api/stripe/webhook/route.ts')
  const internalHook = await import('../src/app/api/internal/stripe-fulfillment/route.ts')

  for (const [handler, header] of [
    [publicHook.POST, 'stripe-signature'],
    [internalHook.POST, 'x-stripe-signature'],
  ] as const) {
    const makeRequest = () => new Request('http://localhost/test', {
      method: 'POST',
      headers: { [header]: 'fixture-invalide', 'x-internal-secret': 'internal-offline' },
      body: '{}',
    })
    delete process.env.STRIPE_SECRET_KEY
    const unavailable = await handler(makeRequest())
    assert.equal(unavailable.status, 503)
    assert.deepEqual(await unavailable.json(), { error: 'Service Stripe non configuré' })
    process.env.STRIPE_SECRET_KEY = 'sk_test_offline'
    assert.equal((await handler(makeRequest())).status, 400)
  }
})

test('Stripe: un retrait et un checkout non configurés sont refusés avant toute écriture', async (t) => {
  const original = process.env.STRIPE_SECRET_KEY
  t.after(() => {
    if (original === undefined) delete process.env.STRIPE_SECRET_KEY
    else process.env.STRIPE_SECRET_KEY = original
  })
  delete process.env.STRIPE_SECRET_KEY
  const checkout = await import('../src/app/api/stripe/checkout/route.ts')
  const withdrawal = await import('../src/app/api/wallet/withdraw/stripe/route.ts')
  for (const [handler, payload] of [
    [checkout.POST, { plan: 'starter', billingPeriod: 'monthly', priceId: 'price_fixture' }],
    [withdrawal.POST, { amount_eur: 100 }],
  ] as const) {
    const response = await handler(new Request('http://localhost/test', {
      method: 'POST',
      body: JSON.stringify(payload),
    }))
    assert.equal(response.status, 503)
    assert.deepEqual(await response.json(), { error: 'Service Stripe non configuré' })
  }
  assert.equal(serviceAccesses, 0)
})
