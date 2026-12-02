/* eslint-disable no-console */
// Secret-free local gates. The allowlist intentionally excludes provider credentials.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { ciHeapOptions } from '../tooling/ci-heap.mjs'

const root = resolve(import.meta.dirname, '..')
const profile = process.argv[2]
const heapOptions = ciHeapOptions(process.env.SUTRA_CI_HEAP_MB)
const nodeTests = [
  'scripts/test-email-sequences.mts',
  'scripts/test-email-preferences.mts',
  'scripts/test-subtitles-route.mts', 'scripts/test-mobile-batch.mts',
  'scripts/test-cinema-project.mts', 'scripts/test-higgsfield-contracts.mts',
  'scripts/test-create-manual-mode.mts',
  'scripts/test-batch-csv.mjs', 'scripts/test-editor-export-quality.mjs',
  'scripts/test-caption-timeline.mts',
  'scripts/test-storyboard-create-draft.mts', 'scripts/test-storyboard-exchange.mts',
  'scripts/test-storyboard-provider.mts', 'scripts/test-remotion-export.mts', 'scripts/test-otio-export.mts',
  'scripts/test-motionlab-launcher.mjs',
  'scripts/test-auto-learn-analytics.mts', 'scripts/test-auto-learn-route.mts', 'scripts/test-auto-learn-memory.mts',
  'scripts/test-auto-trends-memory.mts',
  'scripts/test-durable-request-store.mts',
  'scripts/test-dependency-security-20261109.mjs',
  'scripts/test-development-dependency-security.mjs',
  'scripts/test-admin-stats-routes-20261109.mts',
  'scripts/test-stripe-configuration.mts',
  'scripts/test-ui-honesty-20261109.mts',
  'scripts/test-page-loaders-20261109.mjs',
  'qa/t04-closure-79cd-20261020/music-contracts.test.mts',
  'qa/t04-closure-79cd-20261020/music-provenance.test.mts',
  'qa/t01-certification-20261019/coverr.test.mts',
  'qa/t01-certification-20261019/partner-route.test.mts',
  'qa/t02-final-ab935e5-20261019/diagnostics.test.mts',
  'qa/t02-final-ab935e5-20261019/contact.test.mts',
  'qa/t02-final-ab935e5-20261019/csrf-replay.test.mts',
  'qa/t04-ack-ab935-20261019/stock-contracts.test.mts',
  'qa/t04-ack-ab935-20261019/stock-route.test.mts',
  'qa/t01-create-cancel-20261016/control.test.mts',
  'qa/t01-create-cancel-20261016/client.test.mts',
  'qa/t01-create-cancel-20261016/submission.test.mts',
  'qa/t04-providers-final-20261015/contracts.test.mts',
  'qa/t04-providers-final-20261015/ltx-body.test.mts',
  'qa/t02-final-sha-security-20261015/admin-webhook.test.mts',
  'qa/t06-final-integration-20261015/autopilot.test.mts',
  'qa/t07-final-two-20261015/contracts.test.mjs',
  'qa/t01-closure-20261015/schedule-cas.test.mts',
  'qa/t01-closure-20261015/stock-boundary.test.mts',
  'qa/t01-closure-20261015/shotstack-boundary.test.mts',
  'qa/t07-scheduler-cancel-20261015/client-contracts.test.mts',
  'qa/t07-scheduler-cancel-20261015/status-panel.test.tsx',
  'qa/t01-closure-20261015/production-status.test.mts',
  'qa/t01-closure-20261015/auto-config.test.mts',
  'qa/t04-salad-access-20261015/validate-access.test.mjs',
  'scripts/test-t02-rpc-security-production.mts', 'scripts/test-t02-rpc-security-dependencies.mts',
  'scripts/test-t03-final-durable.mts', 'qa/t03-final-durable-20261015/cancel-ack.test.mts',
  'scripts/test-t02-final-security-grants.mts', 'scripts/test-t06-final-social.mts',
  'qa/t04-final-providers-20261015/container.test.mjs', 'qa/t04-final-providers-20261015/context.test.mjs',
  'qa/t04-final-providers-20261015/salad-read.test.mjs',
  'qa/t08-final-candidate-20261015/cancellation.test.mts',
  'scripts/test-t06-social-validation.mts', 'qa/t04-provider-validation-20261014/probe.test.mjs',
  'scripts/test-t02-final-validation-media.mts',
  'qa/t02-final-validation-20261014/production-error.test.mts',
  'qa/final-delta-20261014/social-feedback.test.mts',
  'scripts/test-t03-orchestration-fixes.mts', 'scripts/test-t03-suno-recovery.mts',
  'scripts/test-t04-provider-fixes.mts', 'scripts/test-t04-pollinations.mts',
  'scripts/test-t02-security-fixes-storage.mts', 'scripts/test-t02-security-fixes-proof.mts',
  'scripts/test-t02-security-fixes-session-media.mts', 'scripts/test-t02-security-fixes-ots.mts',
  'scripts/test-t08-integration-journey.mts',
  'scripts/test-salad-worker.mts', 'scripts/test-salad-host.mts', 'scripts/test-t03-salad-recovery.mts',
  'qa/t02-salad-security-20261014/test-t02-salad-security-contract.mts',
  'qa/t03-salad-recovery-20261014/adapter-recovery.test.mts',
  'scripts/test-t06-social-final.mts', 'scripts/test-t08-final-modes.mts',
  'scripts/test-export-audio-receipt.mts',
  'scripts/test-insee.mjs', 'scripts/test-editor-export.mts', 'scripts/test-export-integration.mts', 'scripts/test-integration.mts', 'scripts/test-ltx-tiers.mjs', 'scripts/test-karma-split.mjs',
  'scripts/test-api-contracts.mts', 'scripts/test-env-contracts.mts', 'scripts/test-suno-contract.mts',
  'qa/t03-provider-complement-20261013/music-recovery.test.mts',
  'qa/t08/providers-20261013/provider-contract-redteam.test.mts',
  'scripts/test-local-engine.mts', 'scripts/test-shotstack-contracts.mts',
  'scripts/test-production-queue.mts', 'scripts/test-auto-export-queue.mts',
  'scripts/test-release-regressions.mts', 'scripts/test-video-contracts.mjs',
  'scripts/test-opentimestamps.mjs', 'scripts/test-ltx-v2-media.mts',
  'scripts/test-social-publication.mts', 'scripts/test-auth-session.mts', 'scripts/test-public-origin.mts',
  'scripts/test-social-multi-account.mts', 'scripts/test-social-multi-account-routes.mts',
  'scripts/test-social-durable-journal.mts', 'scripts/test-social-durable-api-worker.mts',
  'tooling/disposable-database.test.mjs',
  'tooling/ci-heap.test.mjs',
  'scripts/test-pipeline-interruptions.mts', 'scripts/test-pipeline-submit.mts',
  'scripts/test-release-oauth.mts', 'scripts/test-zernio-oauth-contracts.mts', 'scripts/test-security-account.mts', 'scripts/test-t02-oauth-boundaries.mts',
  'scripts/test-private-media.mts', 'scripts/test-security-media.mts', 'scripts/test-security-routes.mts', 'scripts/test-security-storage.mts',
  'scripts/test-t06-social-autonomy.mts', 'scripts/test-t06-social-routes.mts',
  'scripts/test-ltx-v2-contracts.mts', 'scripts/test-provider-safety.mts',
  'src/lib/video-compositor.test.mts', 'src/lib/ffmpeg-concurrency.test.ts',

]
const profiles = {
  contracts: [
    ['contracts', ['--experimental-test-module-mocks', '--import', 'tsx', '--test', '--test-concurrency=2', ...nodeTests]],
    ['durable-submission', ['--experimental-test-module-mocks', '--import', 'tsx', '--test',
      'scripts/test-t03-durable-reliability.mts', 'qa/t03-durable-reliability-20261014/submission.test.mts'],
    { NEXT_PUBLIC_SUPABASE_URL: 'https://db.fixture.invalid' }],
    ['schedule', ['scripts/test-auto-schedule.mjs']],
    ['composition', ['scripts/test-auto-composition.mjs']],
    ['publication', ['scripts/test-auto-publication.mjs']],
    ['promotion', ['qa/purama-promotion/run.mjs']],
  ],
  media: [
    ['retained-real-exports', ['--import', 'tsx', '--test', 'scripts/test-t05-real-export.mts']],
    ['composition-delta', ['--import', 'tsx', '--test', 'scripts/test-t05-composition-fix.mts']],
    ['final-media', ['--import', 'tsx', '--test', 'scripts/test-t05-final-media.mts'],
      { PATH: `${resolve(root, 'qa/t01-final-20261015/cpu-bin')}:${process.env.PATH || ''}`,
        T05_FINAL_GROUP: 'media', T05_FINAL_STAMP: 'ci', FFMPEG_MAX_CONCURRENT_JOBS: '1' }],
    ['salad-media', ['--import', 'tsx', '--test', 'scripts/test-t05-salad-media.mts']],
    ['local-engine', ['--import', 'tsx', '--test', 'scripts/test-local-engine-e2e.mts']],
    ['compositor', ['--experimental-test-module-mocks', '--import', 'tsx', '--import', './scripts/helpers/local-media-fixture.mts', '--test', '--test-concurrency=1', 'src/lib/ffmpeg-compositor.test.ts', 'src/lib/ffmpeg-compositor-formats.test.ts', 'src/lib/media-validation.test.ts']],
  ],
  browser: [['browser', ['scripts/test-ui-isolated.mjs']]],
  'browser-recovery': [['browser-recovery', ['--import', 'tsx', '--test', '--test-concurrency=1',
    'scripts/test-batch-receipts-ui.mjs', 'scripts/test-durable-hook-recovery.mjs', 'scripts/test-admin-users-recovery.mjs', 'scripts/test-email-preferences-ui.mjs']]],
  'browser-social': [
    ['browser-social', ['scripts/test-social-multi-account-ui.mjs']],
    ['browser-social-durable', ['scripts/test-social-durable-ui.mjs']],
  ],
  'browser-cinema': [
    ['browser-cinema', ['scripts/test-cinema-ui.mjs']],
    ['storyboard-draft', ['scripts/test-storyboard-create-draft-ui.mjs']],
    ['render-review', ['scripts/test-storyboard-render-review.mjs']],
  ],
  'cinema-blender': [['cinema-blender', ['--import', 'tsx', '--test', 'scripts/test-cinema-blender.mts']]],
  'browser-profiles': [['profiles', ['scripts/test-ui-isolated.mjs', '--profile-only']]],
  editor: [['editor', ['scripts/test-ui-isolated.mjs', '--editor-only']]],
  legacy: [['legacy', ['scripts/test-ui-isolated.mjs', '--legacy']]],
  'legacy-regressions': [['legacy-regressions', ['scripts/test-ui-isolated.mjs', '--legacy', '--legacy-regressions']]],
  quality: [
    ['typecheck', ['node_modules/typescript/bin/tsc', '--noEmit', '--incremental', 'false']],
    ['lint', ['node_modules/eslint/bin/eslint.js', '.']],
    ['build', ['node_modules/next/dist/bin/next', 'build', '--webpack'], {
      // The build must import server routes without credentials to external services.
      STRIPE_SECRET_KEY: undefined, RESEND_API_KEY: undefined, SUPABASE_SERVICE_ROLE_KEY: undefined,
      RUNPOD_API_KEY: undefined, ELEVENLABS_API_KEY: undefined, SUNO_API_KEY: undefined,
    }],
  ],
}
if (!Object.hasOwn(profiles, profile)) throw new Error('Usage: node scripts/run-ci.mjs contracts|media|quality|browser|browser-recovery|browser-social|browser-cinema|cinema-blender|browser-profiles|editor|legacy|legacy-regressions')
if (readdirSync(root).some(name => name.startsWith('.env') && name !== '.env.example')) {
  throw new Error('Run CI gates in an isolated checkout without local environment files.')
}
const env = Object.fromEntries(['PATH', 'HOME', 'TMPDIR', 'TMP', 'TEMP', 'SystemRoot', 'SUTRA_CHROMIUM_PATH', 'SUTRA_UI_CHROMIUM_PATH'].flatMap(key =>
  process.env[key] ? [[key, process.env[key]]] : []))
Object.assign(env, {
  T02_SALAD_TARGET: root, T03_SALAD_SOURCE: root,
  NODE_OPTIONS: [...heapOptions, `--require=${resolve(root, 'qa/t08/offline.cjs')}`].join(' '),
  CI: '1', SUTRA_UI_PRODUCTION: '1', NEXT_TELEMETRY_DISABLED: '1', OTS_NETWORK: '0', LTX_TRACK_DB: '0',
  NEXT_PUBLIC_SUPABASE_URL: 'https://sutra-test.invalid',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'fixture-anon', NEXT_PUBLIC_APP_SCHEMA: 'sutra',
  SUPABASE_SERVICE_ROLE_KEY: 'fixture-service', STRIPE_SECRET_KEY: 'sk_test_isolated',
  RESEND_API_KEY: 're_isolated',
  RUNPOD_API_KEY: 'fixture-only', RUNPOD_ENDPOINT_ID: 'fixture-endpoint',
  ELEVENLABS_API_KEY: 'fixture-only', SUNO_API_KEY: 'fixture-only',
  SUNO_API_BASE_URL: 'https://api.sunoapi.org/api/v1',
})
const output = resolve(root, 'test-results/ci', profile)
mkdirSync(output, { recursive: true })
const results = []
for (const [name, args, fixtureOverrides = {}] of profiles[profile]) {
  const start = Date.now()
  const result = spawnSync(process.execPath, args, {
    cwd: root, env: { ...env, ...fixtureOverrides }, encoding: 'utf8', timeout: 15 * 60_000, maxBuffer: 32 * 1024 * 1024,
  })
  writeFileSync(resolve(output, `${name}.log`), `${result.stdout || ''}${result.stderr || ''}`)
  const pass = result.status === 0 && !result.error && !result.signal
  results.push({ name, command: ['node', ...args], status: pass ? 'PASS' : 'FAIL',
    exitCode: result.status, signal: result.signal, error: result.error?.code,
    durationMs: Date.now() - start })
  writeFileSync(resolve(output, 'results.json'), JSON.stringify(results, null, 2) + '\n')
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name} (${result.status ?? result.error?.code ?? result.signal}) — test-results/ci/${profile}/${name}.log`)
}
if (results.some(result => result.status !== 'PASS')) process.exitCode = 1
