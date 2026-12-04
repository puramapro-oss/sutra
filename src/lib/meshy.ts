import { createHash } from 'node:crypto'
import { providerRecord } from './provider-response'

// Non-routed server adapter. The existing durable journal must supply both
// authorization callbacks. No independent queue, billing ledger or auto-retry.
// https://docs.meshy.ai/en/api/v2/tasks
const origin = 'https://api.meshy.ai'
const base = origin + '/openapi/v2'
const paths = {
  'image-to-3d': '/image-to-3d',
  'multi-image-to-3d': '/multi-image-to-3d',
  'rig-check': '/rigging/check',
  rig: '/rigging',
  animate: '/animations',
} as const
export type MeshyKind = keyof typeof paths
export type MeshyStatus = 'PENDING' | 'IN_PROGRESS' | 'SUCCEEDED' | 'FAILED' | 'CANCELED'
type RecordValue = Record<string, unknown>
type RigProof = {
  checkId: string; modelId: string; riggable: boolean; animatable: boolean;
  animationType: 'biped' | 'quadruped' | 'other'
}
export type MeshyQuality = 'standard' | 'studio' | 'cinema'
export type MeshyInput =
  | { kind: 'image-to-3d'; imageUrl: string; quality?: MeshyQuality }
  | { kind: 'multi-image-to-3d'; imageUrls: readonly string[]; quality?: MeshyQuality }
  | { kind: 'rig-check'; modelId: string }
  | { kind: 'rig'; modelId: string; check: RigProof; heightMeters: number }
  | { kind: 'animate'; rigId: string; actionId: number }
export interface MeshyHandle { id: string; kind: MeshyKind }
export interface MeshyTask extends MeshyHandle {
  status: MeshyStatus; progress: number | null; expiresAtMs: number | null;
  consumedCredits: number | null; retryAfterSeconds: number | null;
  glbUrl: string | null; rigCheck: RigProof | null
}
export class MeshyError extends Error {
  constructor(code: string, readonly submissionUncertain = false) {
    super(code); this.name = 'MeshyError'
  }
}
function fail(code: string): never { throw new MeshyError('MESHY_' + code) }
function record(v: unknown): RecordValue {
  if (!v || typeof v !== 'object' || Array.isArray(v)) fail('INVALID_RECORD')
  return v as RecordValue
}
function identifier(v: unknown): string {
  if (typeof v !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(v)) fail('INVALID_ID')
  return v
}
function kind(v: unknown): MeshyKind {
  if (typeof v !== 'string' || !Object.hasOwn(paths, v)) fail('INVALID_KIND')
  return v as MeshyKind
}
function status(v: unknown): MeshyStatus {
  if (!['PENDING','IN_PROGRESS','SUCCEEDED','FAILED','CANCELED'].includes(v as string)) fail('INVALID_STATUS')
  return v as MeshyStatus
}
function integer(v: unknown, min: number, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min || v > max) fail('INVALID_NUMBER')
  return v
}
function secureUrl(v: unknown, origins: readonly string[]): string {
  if (typeof v !== 'string' || v.length > 8192 || /[\x00-\x20\x7f\\]/.test(v)) fail('INVALID_URL')
  let u: URL
  try { u = new URL(v) } catch { fail('INVALID_URL') }
  if (u.protocol !== 'https:' || u.username || u.password || u.hash || !origins.includes(u.origin)) fail('URL_NOT_ALLOWED')
  return v // keep signed query intact; never fetch an asset in this adapter
}
function serverOnly() {
  if (typeof window !== 'undefined' || typeof process === 'undefined' || !process.versions?.node) fail('SERVER_ONLY')
}
function exactKeys(v: RecordValue, allowed: readonly string[]) {
  if (Object.keys(v).some(k => !allowed.includes(k))) fail('UNKNOWN_FIELD')
}
function parseRigProof(v: unknown): RigProof {
  const r = record(v)
  if (typeof r.riggable !== 'boolean' || typeof r.animatable !== 'boolean' ||
      !['biped','quadruped','other'].includes(r.animationType as string) ||
      (r.animatable && !r.riggable) || (r.riggable && r.animationType === 'other')) fail('INVALID_RIG_PROOF')
  return {
    checkId: identifier(r.checkId), modelId: identifier(r.modelId),
    riggable: r.riggable, animatable: r.animatable,
    animationType: r.animationType as RigProof['animationType'],
  }
}
/** Deterministic provider payload; caller authorizes source assets, task ownership
 * and any dependency receipts in its existing journal before claim. */
export function prepareMeshyRequest(input: MeshyInput, inputOrigins: readonly string[]) {
  serverOnly()
  const r = record(input), k = kind(r.kind)
  let body: RecordValue, dependencyCheckId: string | null = null
  switch (k) {
    case 'image-to-3d':
    case 'multi-image-to-3d': {
      const single = k === 'image-to-3d'
      exactKeys(r, single ? ['kind','imageUrl','quality'] : ['kind','imageUrls','quality'])
      const quality = r.quality === undefined ? 'standard' : r.quality
      if (!['standard','studio','cinema'].includes(quality as string)) fail('INVALID_QUALITY')
      if (!single && (!Array.isArray(r.imageUrls) || r.imageUrls.length < 2 || r.imageUrls.length > 4)) fail('INVALID_VIEWS')
      const images = single ? [secureUrl(r.imageUrl, inputOrigins)]
        : (r.imageUrls as unknown[]).map(u => secureUrl(u,inputOrigins))
      if (new Set(images).size !== images.length) fail('DUPLICATE_VIEW')
      body = { ...(single ? { image_url: images[0] } : { image_urls: images }),
        ai_model: 'meshy-7.1', should_texture: true, texture_model: 'meshy-7', target_formats: ['glb'],
        ...(quality === 'standard' ? {} : { geometry_resolution: single && quality === 'cinema' ? '4k' : '2k',
          enable_pbr: true, texture_resolution: quality === 'cinema' ? '8k' : '4k' }) }
      break
    }
    case 'rig-check':
      exactKeys(r,['kind','modelId'])
      body = { input_task_id: identifier(r.modelId) }; break
    case 'rig': {
      exactKeys(r,['kind','modelId','check','heightMeters'])
      const proof = parseRigProof(r.check), modelId = identifier(r.modelId)
      if (proof.modelId !== modelId || !proof.riggable || !proof.animatable) fail('RIG_CHECK_REQUIRED')
      if (typeof r.heightMeters !== 'number' || !Number.isFinite(r.heightMeters) ||
        r.heightMeters <= 0 || r.heightMeters > 100) fail('INVALID_HEIGHT')
      dependencyCheckId = proof.checkId
      body = { input_task_id: modelId, animation_type: proof.animationType, height_meters: r.heightMeters }
      break
    }
    case 'animate':
      exactKeys(r,['kind','rigId','actionId'])
      body = { rig_task_id: identifier(r.rigId), action_id: integer(r.actionId,0) }; break
  }
  const serialized = JSON.stringify(body)
  const fingerprint = createHash('sha256').update(JSON.stringify({
    version: 1, provider: 'meshy-v2', kind: k, dependencyCheckId, body
  })).digest('hex')
  return Object.freeze({ kind: k, path: paths[k], serialized, fingerprint, dependencyCheckId })
}
function nullableNumber(v: unknown, max = Number.MAX_SAFE_INTEGER): number | null {
  return v == null ? null : integer(v,0,max)
}
function retryAfter(response: Response): number | null {
  const v = response.headers.get('retry-after')
  if (!v || !/^\d{1,6}$/.test(v)) return null
  return Math.min(3600,Math.max(1,Number(v)))
}
function parseTask(data: RecordValue, handle: MeshyHandle, response: Response, now: number): MeshyTask {
  if (identifier(data.id) !== handle.id || kind(data.type) !== handle.kind) fail('TASK_IDENTITY_MISMATCH')
  const s = status(data.status)
  const progress = nullableNumber(data.progress,100), expiresAtMs = nullableNumber(data.expires_at)
  let glbUrl: string | null = null, rigCheck: RigProof | null = null
  if (s === 'SUCCEEDED') {
    if (progress !== 100) fail('INVALID_SUCCESS')
    const output = record(data.output)
    if (handle.kind === 'rig-check') {
      rigCheck = Object.freeze(parseRigProof({ checkId: handle.id,
        modelId: record(data.input).input_task_id, riggable: output.riggable,
        animatable: output.animatable, animationType: output.animation_type }))
    } else {
      if (expiresAtMs === null || expiresAtMs <= now) fail('OUTPUT_EXPIRED')
      const value = handle.kind === 'rig' ? output.rigged_character_glb_url
        : handle.kind === 'animate' ? output.animation_glb_url : record(output.model_urls).glb
      glbUrl = secureUrl(value,['https://assets.meshy.ai'])
    }
  }
  return Object.freeze({ ...handle, status:s, progress, expiresAtMs, glbUrl, rigCheck,
    consumedCredits: nullableNumber(data.consumed_credits), retryAfterSeconds: retryAfter(response) })
}
export interface MeshyClientOptions {
  credentials: string
  /** Server-side deployment policy; false by default. Not supplied by browser. */
  commercialUseApproved?: boolean
  inputOrigins: readonly string[]
  fetch?: typeof fetch
  now?: () => number
  requestTimeoutMs?: number
  /** Must atomically consume the existing durable submission claim, bind
   * tenant, provider account, fingerprint, source/dependency rights and budget.
   * Return true only once. A lost response remains reconciliation_required.
   * This module cannot itself prove that the caller implements this contract. */
  claimSubmission: (intent: Readonly<{
    intentId: string; fingerprint: string; kind: MeshyKind; dependencyCheckId: string | null
  }>) => Promise<boolean>
  /** Must verify the requested handle belongs to this account and tenant. */
  authorizeRead: (handle: Readonly<MeshyHandle>) => Promise<boolean>
}
export function createMeshyClient(options: MeshyClientOptions) {
  serverOnly()
  if (!options || typeof options.credentials !== 'string' ||
      !/^[!-~]{1,4096}$/.test(options.credentials)) fail('CREDENTIALS_REQUIRED')
  const { credentials, claimSubmission, authorizeRead } = options
  if (typeof claimSubmission !== 'function' || typeof authorizeRead !== 'function') fail('JOURNAL_REQUIRED')
  const approved = options.commercialUseApproved === true
  const origins = [...options.inputOrigins]
  for (const o of origins) if (secureUrl(o,[o]) !== o || new URL(o).origin !== o) fail('INVALID_ORIGIN')
  const request = options.fetch ?? fetch, now = options.now ?? Date.now
  const timeout = integer(options.requestTimeoutMs ?? 30000,1,120000)
  // Additional process-local guard; durable atomic claim remains mandatory.
  const inFlight = new Set<string>()
  async function http(path: string, method: 'GET'|'POST', body?: string, signal?: AbortSignal) {
    if (signal?.aborted) fail('ABORTED_BEFORE_SEND')
    const deadline = AbortSignal.timeout(timeout)
    const combined = signal ? AbortSignal.any([signal,deadline]) : deadline
    let response: Response
    try {
      response = await request(base + path,{ method, headers: { Authorization: 'Bearer ' + credentials,
        ...(body ? {'Content-Type':'application/json'} : {}) }, body, signal:combined,
        redirect:'error', cache:'no-store', credentials:'omit' })
    } catch { throw new MeshyError('MESHY_TRANSPORT_FAILED',method==='POST') }
    try {
      if (response.redirected || (response.url && new URL(response.url).href !== base + path)) fail('REDIRECT_REJECTED')
      if (!response.ok || (method==='GET' ? response.status !== 200 : ![200,202].includes(response.status))) fail('HTTP_' + response.status)
      return { response, data:await providerRecord(response,combined) }
    } catch (e) {
      void response.body?.cancel().catch(()=>{})
      throw new MeshyError(e instanceof MeshyError ? e.message : 'MESHY_INVALID_RESPONSE',method==='POST')
    }
  }
  async function submit(input: MeshyInput, intent: { id: string; fingerprint: string }, signal?: AbortSignal) {
    if (!approved) fail('COMMERCIAL_APPROVAL_REQUIRED')
    const prepared = prepareMeshyRequest(input,origins)
    const intentId = identifier(intent?.id)
    if (intent?.fingerprint !== prepared.fingerprint) fail('INTENT_MISMATCH')
    if (signal?.aborted) fail('ABORTED_BEFORE_SEND')
    if (inFlight.has(intentId)) fail('INTENT_IN_FLIGHT')
    inFlight.add(intentId)
    try {
      let granted: boolean
      try { granted = await claimSubmission(Object.freeze({ intentId, fingerprint: prepared.fingerprint,
        kind: prepared.kind, dependencyCheckId: prepared.dependencyCheckId })) }
      catch { fail('CLAIM_UNAVAILABLE') }
      if (granted !== true) fail('CLAIM_REFUSED')
      const {response,data} = await http(prepared.path,'POST',prepared.serialized,signal)
      try {
        const id = identifier(data.id)
        if (kind(data.type) !== prepared.kind) fail('TASK_IDENTITY_MISMATCH')
        const location = response.headers.get('location')
        if (location && location !== '/openapi/v2/tasks/' + id && location !== base + '/tasks/' + id) fail('INVALID_LOCATION')
        return Object.freeze({ id, kind: prepared.kind, status: status(data.status), retryAfterSeconds: retryAfter(response) })
      } catch { throw new MeshyError('MESHY_INVALID_SUBMISSION_RECEIPT',true) }
    } finally { inFlight.delete(intentId) }
  }
  async function poll(original: MeshyHandle, signal?: AbortSignal): Promise<MeshyTask> {
    const handle = Object.freeze({ id:identifier(original?.id),kind:kind(original?.kind) })
    if (signal?.aborted) fail('ABORTED_BEFORE_SEND')
    let allowed: boolean
    try { allowed = await authorizeRead(handle) } catch { fail('READ_AUTH_UNAVAILABLE') }
    if (allowed !== true) fail('READ_REFUSED')
    const {response,data} = await http('/tasks/' + handle.id,'GET',undefined,signal)
    return parseTask(data,handle,response,integer(now(),0))
  }
  return { submit,poll }
}
