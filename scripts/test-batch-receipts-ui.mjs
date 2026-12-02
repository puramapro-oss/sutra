import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { chromium } from '@playwright/test'
import { build } from 'esbuild'

let browser, script
const base = 'https://batch.fixture.invalid'
const jobId = '00000000-0000-4000-8000-000000000001'

before(async () => {
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(), loader: 'tsx',
      contents: `
        import React from 'react'
        import { createRoot } from 'react-dom/client'
        import { useBatch } from './src/hooks/useBatch'
        function BatchProbe() {
          const batch = useBatch('free')
          return <>
            <input type="file" onChange={batch.handleCSVUpload} />
            <button onClick={batch.processQueue}>Generate</button>
            <output>{JSON.stringify(batch.items.map(item => [item.status, item.videoId ?? null]))}</output>
          </>
        }
        createRoot(document.getElementById('root')).render(<BatchProbe />)
      `,
    },
    bundle: true, write: false, define: { 'process.env.NODE_ENV': '"production"', 'process.env.NEXT_PUBLIC_PILOT_MODE': '"true"' },
  })
  script = bundle.outputFiles[0].text
  browser = await chromium.launch(process.env.SUTRA_CHROMIUM_PATH ? { executablePath: process.env.SUTRA_CHROMIUM_PATH } : {})
})
after(async () => { await browser?.close() })

async function exercise(receipt, expected, tracking) {
  const page = await browser.newPage()
  page.setDefaultTimeout(5_000)
  const calls = []
  let releaseStatus
  const statusGate = new Promise(resolve => { releaseStatus = resolve })
  try {
    await page.route('**/*', async route => {
      const { origin, pathname } = new URL(route.request().url())
      if (origin !== base) return route.abort()
      if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' })
      calls.push([route.request().method(), pathname])
      if (pathname === '/api/create') return route.fulfill({ status: receipt.status, json: receipt.body })
      if (tracking && pathname === '/api/video/status/' + jobId) {
        await statusGate
        return route.fulfill({ json: { jobId, ...tracking } })
      }
      return route.abort()
    })
    await page.goto(base)
    await page.addScriptTag({ content: script })
    await page.locator('input').setInputFiles({ name: 'topics.csv', mimeType: 'text/csv', buffer: Buffer.from('Un sujet de test') })
    const state = page.locator('output')
    await state.filter({ hasText: 'pending' }).waitFor()
    // A same-tick repeated click must not launch two copies of the queue.
    await page.getByRole('button', { name: 'Generate' }).evaluate(button => { button.click(); button.click() })
    if (tracking) {
      await page.waitForRequest(request => request.url() === base + '/api/video/status/' + jobId, { timeout: 8_000 })
      assert.deepEqual(JSON.parse(await state.innerText()), [['generating', null]])
      releaseStatus()
    }
    await state.filter({ hasText: expected[0] }).waitFor({ timeout: 2000 })
    assert.deepEqual(JSON.parse(await state.innerText()), [expected])
    assert.deepEqual(calls, [['POST', '/api/create'], ...(tracking ? [['GET', '/api/video/status/' + jobId]] : [])])
  } finally {
    releaseStatus()
    await page.close()
  }
}

test('immediate creation captures the nested video ID exactly once', () =>
  exercise({ status: 200, body: { success: true, video: { id: 'final-video' }, jobId } }, ['done', 'final-video']))

test('queued import waits for the server to confirm the finished video', () =>
  exercise({ status: 202, body: { success: false, status: 'queued', videoId: 'reserved', jobId } },
    ['done', 'final-video'], { status: 'done', videoId: 'final-video' }))

test('malformed successful HTTP response cannot finish a row', () =>
  exercise({ status: 200, body: { success: true, jobId } }, ['error', null]))

test('failed queued work cannot complete a row', () =>
  exercise({ status: 202, body: { success: false, status: 'queued', videoId: 'reserved', jobId } },
    ['error', null], { status: 'failed', videoId: 'reserved' }))

test('an explicit refusal in an HTTP 200 body never confirms its reserved ID', () =>
  exercise({ status: 200, body: { success: false, status: 'failed', videoId: 'reserved', jobId } }, ['error', null]))
