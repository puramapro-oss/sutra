import { parse } from 'csv-parse/browser/esm/sync'
import type { Plan } from '@/types'
import type { BatchItem } from '@/types/batch'

export const BATCH_LIMITS: Record<Plan, number> = {
  free: 2,
  starter: 5,
  creator: 20,
  empire: 9999,
  enterprise: 9999,
  admin: 9999,
}

export const FORMATS: { value: '16:9' | '9:16' | '1:1'; label: string }[] = [
  { value: '16:9', label: '16:9 Paysage' },
  { value: '9:16', label: '9:16 Portrait' },
  { value: '1:1', label: '1:1 Carre' },
]

export const QUALITIES: { value: '720p' | '1080p' | '4k'; label: string; minPlan: Plan }[] = [
  { value: '720p', label: '720p', minPlan: 'free' },
  { value: '1080p', label: '1080p', minPlan: 'creator' },
  { value: '4k', label: '4K', minPlan: 'empire' },
]

export const PLAN_ORDER: Plan[] = ['free', 'starter', 'creator', 'empire', 'enterprise', 'admin']

export function planAtLeast(userPlan: string, minPlan: string): boolean {
  const requiredRank = PLAN_ORDER.findIndex(plan => plan === minPlan)
  const currentRank = PLAN_ORDER.findIndex(plan => plan === userPlan)
  return requiredRank >= 0 && currentRank >= requiredRank
}

export function generateId(): string {
  return `batch-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export function parseCSV(text: string): Partial<BatchItem>[] {
  const rows: string[][] = parse(text, {
    bom: true,
    trim: true,
    skip_empty_lines: true,
    relax_column_count: true,
  })
  const items: Partial<BatchItem>[] = []
  for (const [index, columns] of rows.entries()) {
    const [topic, format, quality, style] = columns.map(value => value.trim())
    if (columns.length > 4) {
      throw new Error(`Ligne ${index + 1} : quatre colonnes maximum. Entourez de guillemets les champs contenant une virgule.`)
    }
    const isHeader = index === 0 && /^(sujet|topic)$/i.test(topic) && /^format$/i.test(format ?? '')
      && /^(qualit[ée]|quality)$/i.test(quality ?? '') && /^style$/i.test(style ?? '')
    if (isHeader || !topic) continue
    const item: Partial<BatchItem> = { topic }
    const selectedFormat = FORMATS.find(option => option.value === format)
    const selectedQuality = QUALITIES.find(option => option.value === quality)
    if (selectedFormat) item.format = selectedFormat.value
    if (selectedQuality) item.quality = selectedQuality.value
    if (style) item.style = style
    items.push(item)
  }
  return items
}
