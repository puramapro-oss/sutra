import type { SubtitleEntry } from '@/types'

function isTimestamp(value: unknown): value is number {
  return typeof value === 'number' && value >= 0 && Number.isSafeInteger(Math.round(value * 1000))
}

function isCue(value: unknown): value is SubtitleEntry {
  if (typeof value !== 'object' || value === null) return false
  return 'text' in value && typeof value.text === 'string' && value.text.trim().length > 0
    && 'start' in value && isTimestamp(value.start)
    && 'end' in value && isTimestamp(value.end) && value.end >= value.start
}

export async function readSubtitleRequest(req: Request): Promise<{
  subtitles: SubtitleEntry[]
  targetLang?: unknown
} | null> {
  const body: unknown = await req.json().catch(() => null)
  if (typeof body !== 'object' || body === null || !('subtitles' in body)) return null
  const { subtitles } = body
  if (!Array.isArray(subtitles) || subtitles.length === 0 || !subtitles.every(isCue)) return null
  return { subtitles, targetLang: 'targetLang' in body ? body.targetLang : undefined }
}
