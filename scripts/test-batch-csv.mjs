import assert from 'node:assert/strict'
import test from 'node:test'
import { parseCSV } from '../src/lib/batch-utils.ts'

test('keeps quoted commas, escaped quotes and embedded line breaks in their fields', () => {
  const rows = parseCSV('"Un sujet, deux acteurs",9:16,1080p,"Style ""cinéma"""\r\n"Deux\nlignes",1:1,4k,Art')
  assert.deepEqual(rows, [
    { topic: 'Un sujet, deux acteurs', format: '9:16', quality: '1080p', style: 'Style "cinéma"' },
    { topic: 'Deux\nlignes', format: '1:1', quality: '4k', style: 'Art' },
  ])
})

test('recognizes the advertised header with BOM, blank lines, case and accents', () => {
  const rows = parseCSV('\uFEFF\r\nSUJET,FORMAT,QUALITÉ,STYLE\r\n   \r\nPremier sujet,16:9,,\r\n')
  assert.deepEqual(rows, [{ topic: 'Premier sujet', format: '16:9' }])
})

test('keeps legacy headerless files, optional fields and default overrides', () => {
  assert.deepEqual(parseCSV('Sujet\nAutre sujet,invalid,unknown, Nature \n,,,'), [
    { topic: 'Sujet' }, { topic: 'Autre sujet', style: 'Nature' },
  ])
  assert.deepEqual(parseCSV('Topic,Format,Quality,Style\n'), [])
  assert.deepEqual(parseCSV(''), [])
})

test('rejects extra columns and incomplete quoting before returning any rows', () => {
  assert.throws(() => parseCSV('Avant\nSujet,16:9,720p,Art,Erreur'), /quatre colonnes/)
  assert.throws(() => parseCSV('Avant\n"Guillemets incomplets'))
})
