import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase-server'
import { generateSRT } from '@/lib/subtitles'
import { readSubtitleRequest } from '@/lib/subtitle-request'

export async function POST(req: Request) {
  try {
    const supabase = await createServerClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser()

    if (authError || !user) {
      return NextResponse.json({ error: 'Non autorise' }, { status: 401 })
    }

    const body = await readSubtitleRequest(req)
    if (!body) {
      return NextResponse.json({ error: 'Sous-titres requis' }, { status: 400 })
    }

    const srt = generateSRT(body.subtitles)

    return new Response(srt, {
      status: 200,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': 'attachment; filename="subtitles.srt"',
      },
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erreur lors de l\'export des sous-titres'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
