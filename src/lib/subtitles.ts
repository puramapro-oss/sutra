import type { SubtitleEntry } from '@/types'
import { askClaude } from '@/lib/claude'
import { z } from 'zod'

// ─── Types ───────────────────────────────────────────────────────────

export type SubtitleStyle = 'classic' | 'tiktok' | 'karaoke' | 'minimal'

export interface SubtitleConfig {
  style: SubtitleStyle
  fontSize: 'sm' | 'md' | 'lg' | 'xl'
  color: string
  backgroundColor: string
  position: 'top' | 'center' | 'bottom'
  fontFamily: string
  animation: 'none' | 'fade' | 'pop' | 'typewriter'
}

// ─── Constants ───────────────────────────────────────────────────────

export const DEFAULT_SUBTITLE_CONFIG: SubtitleConfig = {
  style: 'tiktok',
  fontSize: 'lg',
  color: '#FFFFFF',
  backgroundColor: '#00000080',
  position: 'bottom',
  fontFamily: 'Space Grotesk',
  animation: 'pop',
}

export const SUBTITLE_STYLES: Array<{
  id: SubtitleStyle
  label: string
  description: string
  preview: string
}> = [
  {
    id: 'classic',
    label: 'Classique',
    description: 'Sous-titres complets phrase par phrase, style cinema',
    preview: 'Bienvenue dans cette video incroyable',
  },
  {
    id: 'tiktok',
    label: 'TikTok',
    description: 'Mots rapides 2-3 par ecran, style viral',
    preview: 'ATTENDEZ\nLA SUITE',
  },
  {
    id: 'karaoke',
    label: 'Karaoke',
    description: 'Mot par mot avec surlignage progressif',
    preview: 'Chaque. Mot. Compte.',
  },
  {
    id: 'minimal',
    label: 'Minimal',
    description: 'Texte complet en groupes courts, style epure',
    preview: 'Idee principale',
  },
]

export const SUBTITLE_FONTS: string[] = [
  'Space Grotesk',
  'Inter',
  'Montserrat',
  'Oswald',
  'Bebas Neue',
  'Poppins',
  'Roboto',
  'Playfair Display',
  'DM Sans',
  'Outfit',
]

export const SUBTITLE_COLORS: string[] = [
  '#FFFFFF',
  '#F8FAFC',
  '#FBBF24',
  '#A78BFA',
  '#34D399',
  '#F87171',
  '#60A5FA',
  '#FB923C',
  '#F472B6',
  '#2DD4BF',
]

// ─── SRT Generation ──────────────────────────────────────────────────

function formatSRTTime(seconds: number): string {
  // Round once before splitting units: a carry must never produce ",1000".
  const milliseconds = Math.round(seconds * 1000)
  const ms = milliseconds % 1000
  const totalSeconds = (milliseconds - ms) / 1000
  const s = totalSeconds % 60
  const totalMinutes = (totalSeconds - s) / 60
  const m = totalMinutes % 60
  const h = (totalMinutes - m) / 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`
}

function parseSRTTime(time: string): number | null {
  const match = time.match(/^(\d{2,}):([0-5]\d):([0-5]\d)[,.](\d{3})$/)
  if (!match) return null
  const [, h, m, s, ms] = match
  const milliseconds = ((Number(h) * 60 + Number(m)) * 60 + Number(s)) * 1000 + Number(ms)
  return Number.isSafeInteger(milliseconds) ? milliseconds / 1000 : null
}

export function generateSRT(subtitles: SubtitleEntry[]): string {
  return subtitles
    .map((entry, index) => {
      const startTime = formatSRTTime(entry.start)
      const endTime = formatSRTTime(entry.end)
      return `${index + 1}\n${startTime} --> ${endTime}\n${entry.text}`
    })
    .join('\n\n')
}

export function parseSRT(srt: string): SubtitleEntry[] {
  // Normalize file line endings before recognizing empty cue separators.
  // Only spaces and tabs on separator lines are ignored; cue text stays intact.
  const blocks = srt.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
    .trim().split(/\n(?:[ \t]*\n)+/)
  const entries: SubtitleEntry[] = []

  for (const block of blocks) {
    const lines = block.split('\n')
    if (lines.length < 3) continue

    const timeLine = lines[1]
    const timeMatch = timeLine.match(/^([\d:,.]+)\s*-->\s*([\d:,.]+)(?=\s|$)/)
    if (!timeMatch) continue

    const start = parseSRTTime(timeMatch[1])
    const end = parseSRTTime(timeMatch[2])
    if (start === null || end === null || end < start) continue
    const text = lines.slice(2).join('\n').trim()

    if (text) {
      entries.push({ text, start, end })
    }
  }

  return entries
}

// ─── Translation ─────────────────────────────────────────────────────

export class SubtitleTranslationError extends Error {
  constructor() {
    super('La traduction reçue est incomplète ou illisible.')
  }
}

const translatedCueSchema = z.object({
  id: z.number().int().positive(),
  text: z.string().trim().min(1),
})

export async function translateSubtitles(
  subtitles: SubtitleEntry[],
  targetLang: string,
  userId?: string
): Promise<SubtitleEntry[]> {
  if (subtitles.length === 0) return []

  const prompt = JSON.stringify({
    targetLanguage: targetLang,
    subtitles: subtitles.map(({ text }, i) => ({ id: i + 1, text })),
  })
  const result = await askClaude(prompt, {
    system: 'Traduis chaque sous-titre dans targetLanguage. Renvoie uniquement un tableau JSON d’objets { "id": 1, "text": "traduction" }. Conserve chaque id exactement une fois, les retours à la ligne utiles et les nombres du texte.',
    userId,
  })

  let value: unknown
  try {
    value = JSON.parse(result)
  } catch {
    throw new SubtitleTranslationError()
  }
  const parsed = z.array(translatedCueSchema).length(subtitles.length).safeParse(value)
  if (!parsed.success) throw new SubtitleTranslationError()
  const translations = new Map(parsed.data.map(({ id, text }) => [id, text]))
  return subtitles.map((cue, i) => {
    const text = translations.get(i + 1)
    if (text === undefined) throw new SubtitleTranslationError()
    return { ...cue, text }
  })
}

// ─── Auto Generation ─────────────────────────────────────────────────

export function autoGenerateSubtitles(
  narration: string,
  totalDuration: number,
  style: SubtitleStyle
): SubtitleEntry[] {
  if (!narration.trim()) return []

  switch (style) {
    case 'tiktok':
      return generateTikTokStyle(narration, totalDuration)
    case 'karaoke':
      return generateKaraokeStyle(narration, totalDuration)
    case 'minimal':
      return generateMinimalStyle(narration, totalDuration)
    case 'classic':
    default:
      return generateClassicStyle(narration, totalDuration)
  }
}

// ─── Style Generators ────────────────────────────────────────────────

function generateClassicStyle(narration: string, totalDuration: number): SubtitleEntry[] {
  const sentences = narration
    .split(/(?<=[.!?…])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)

  if (sentences.length === 0) return []

  const totalChars = sentences.reduce((sum, s) => sum + s.length, 0)
  const weights = sentences.map(sentence => Math.max(1.5, sentence.length / totalChars * totalDuration))
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0)
  let elapsedWeight = 0
  let previousEnd = 0

  // The preferred reading minimum is a weight, not permission to extend the
  // video. Normalize every sentence into the supplied duration without losing text.
  return sentences.map((text, index) => {
    elapsedWeight += weights[index]
    // Preserve millisecond intermediate boundaries and the exact final duration,
    // including the existing positive sub-millisecond input contract.
    const end = index === sentences.length - 1 ? totalDuration
      : Math.min(totalDuration, Math.round(totalDuration * (elapsedWeight / totalWeight) * 1000) / 1000)
    const entry = { text, start: previousEnd, end }
    previousEnd = end
    return entry
  })
}

function generateTikTokStyle(narration: string, totalDuration: number): SubtitleEntry[] {
  const words = narration.split(/\s+/).filter((w) => w.length > 0)
  if (words.length === 0) return []

  const chunks: string[] = []
  for (let i = 0; i < words.length; i += 3) {
    const chunk = words.slice(i, Math.min(i + 3, words.length)).join(' ')
    chunks.push(chunk.toUpperCase())
  }

  const durationPerChunk = totalDuration / chunks.length
  const entries: SubtitleEntry[] = []

  for (let i = 0; i < chunks.length; i++) {
    const start = i * durationPerChunk
    const end = Math.min((i + 1) * durationPerChunk, totalDuration)
    entries.push({
      text: chunks[i],
      start: Math.round(start * 1000) / 1000,
      end: Math.round(end * 1000) / 1000,
    })
  }

  return entries
}

function generateKaraokeStyle(narration: string, totalDuration: number): SubtitleEntry[] {
  const words = narration.split(/\s+/).filter((w) => w.length > 0)
  if (words.length === 0) return []

  const durationPerWord = totalDuration / words.length
  const entries: SubtitleEntry[] = []

  for (let i = 0; i < words.length; i++) {
    const start = i * durationPerWord
    const end = Math.min((i + 1) * durationPerWord, totalDuration)
    entries.push({
      text: words[i],
      start: Math.round(start * 1000) / 1000,
      end: Math.round(end * 1000) / 1000,
    })
  }

  return entries
}

function generateMinimalStyle(narration: string, totalDuration: number): SubtitleEntry[] {
  const words = narration.split(/\s+/).filter((word) => word.length > 0)
  if (words.length === 0) return []

  // Compact presentation must keep every word, its order and its punctuation.
  const chunks: string[] = []
  for (let i = 0; i < words.length; i += 6) {
    chunks.push(words.slice(i, i + 6).join(' '))
  }

  // Keep the API's existing sub-millisecond duration contract. Only SRT output
  // rounds to milliseconds; very short cues can share an exported timestamp.
  // These estimated timings cover the duration without inventing silent gaps.
  return chunks.map((text, index) => ({
    text,
    start: totalDuration * (index / chunks.length),
    end: totalDuration * ((index + 1) / chunks.length),
  }))
}
