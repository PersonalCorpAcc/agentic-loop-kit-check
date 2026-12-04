import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ALL_MARKERS, PLATFORM_MARKERS, replaceBlock, stripMarkerBlocks } from './markers.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '../..')

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules') yield* walk(path.join(dir, entry.name))
    } else if (/\.(md|mdx|js|json)$/.test(entry.name)) {
      yield path.join(dir, entry.name)
    }
  }
}

function markersIn(root) {
  const found = new Set()
  for (const file of walk(root)) {
    for (const m of fs.readFileSync(file, 'utf-8').matchAll(/<!--\s*KIT-[A-Z-]+\s*-->/g)) found.add(m[0].replace(/\s+/g, ' '))
  }
  return found
}

describe('marker constants (feature 004, FR-026)', () => {
  it('every marker in the payload is an exported constant', () => {
    const payload = markersIn(path.join(ROOT, 'payload'))
    const unknown = [...payload].filter(m => !ALL_MARKERS.includes(m))
    expect(unknown).toEqual([])
    expect(payload.has(PLATFORM_MARKERS.ARCHIVE.start)).toBe(true)
    // Every platform marker the installer knows is one the payload carries: none is left over.
    for (const { start } of Object.values(PLATFORM_MARKERS)) expect(payload.has(start), start).toBe(true)
  })

  it('no vendor-prefixed marker remains in payload or installer', () => {
    const legacy = []
    for (const root of ['payload', 'cli']) {
      for (const file of walk(path.join(ROOT, root))) {
        if (/\.test\.js$/.test(file)) continue
        for (const m of fs.readFileSync(file, 'utf-8').matchAll(/PC-(PLATFORM|OPTIMIZATION|GUARDRAILS|NOT-INITIALIZED)[A-Z-]*/g)) legacy.push(`${path.relative(ROOT, file)}: ${m[0]}`)
      }
    }
    expect(legacy).toEqual([])
  })
})

describe('marker blocks (feature 009)', () => {
  const { start, end } = PLATFORM_MARKERS.ARCHIVE

  it('replaces a block with a replacer function, so shell quoting stays literal', () => {
    const body = "printf $'a\\n' && echo $& $`"
    expect(replaceBlock(`x\n${start}\nold\n${end}\ny`, start, end, body)).toBe(`x\n${start}\n${body}\n${end}\ny`)
    expect(replaceBlock('no markers', start, end, body)).toBe('no markers')
  })

  it('strips what lies between every pair, keeping the markers', () => {
    expect(stripMarkerBlocks(`a\n${start}\nfilled\n${end}\nb`)).toBe(`a\n${start}${end}\nb`)
    expect(stripMarkerBlocks('no markers')).toBe('no markers')
  })
})
