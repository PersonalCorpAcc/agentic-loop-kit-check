// Feature 004: the eight loop capabilities are skill/command pairs of one name,
// state their guarantees, and nothing carries a vendor prefix.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '../..')
const HARNESS = path.join(ROOT, 'payload')
const SKILLS = path.join(HARNESS, '.agents', 'skills')
const COMMANDS = path.join(HARNESS, '.agents', 'commands')

// The contract's own file, not a copy of it (deep review K-08).
const CONTRACT = JSON.parse(fs.readFileSync(path.resolve(ROOT, '../../contracts/capabilities.json'), 'utf-8')).capabilities

// Phrases each capability's own text must carry, taken from
// specs/001-repo-profile-schema/contracts/capabilities.md (must-not column).
const GUARANTEES = {
  'plan-run': ['current HEAD', 'never switches, stashes, fetches, pulls, merges'],
  'plan-explore': ['MUST NOT write, edit, or create any file'],
  'plan-propose': ['READ-ONLY UNTIL CONFIRMED'],
  'plan-implement': ['tasks the plan did not declare'],
  'plan-archive': ['caller owns the git operations'],
  'plan-story': ['No files, no OpenSpec changes, no branches'],
  'repo-verify': ['do not switch branches, push, create pull requests or backlog items, or contact external platforms'],
  'repo-audit': ['never run a mutation-capable install'],
}

const TEXT_EXT = new Set(['.md', '.mdx', '.json', '.jsonc', '.js', '.mjs', '.ts', '.tsx', '.yaml', '.yml', '.txt'])
const SKIP_DIRS = new Set(['node_modules', '.next', '.source', 'out'])

function* walk(dir, rel = '') {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const relPath = rel ? `${rel}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue
      yield* walk(path.join(dir, entry.name), relPath)
    } else if (TEXT_EXT.has(path.extname(entry.name)) && !entry.name.endsWith('.test.js')) {
      yield { file: path.join(dir, entry.name), rel: relPath }
    }
  }
}

function brandHits(root) {
  const hits = []
  for (const { file, rel } of walk(root)) {
    const text = fs.readFileSync(file, 'utf-8')
    for (const m of text.matchAll(/(?<![\w-])(?:pc|PC)-[\w*-]*/g)) hits.push(`${rel}: ${m[0]}`)
  }
  return hits
}

describe('capabilities as skill/command pairs', () => {
  it('names every command after the skill it loads', () => {
    const problems = []
    for (const file of fs.readdirSync(COMMANDS).filter(f => f.endsWith('.md'))) {
      const stem = file.replace(/\.md$/, '')
      const text = fs.readFileSync(path.join(COMMANDS, file), 'utf-8')
      const m = text.match(/Load the `([a-z-]+)` skill/)
      if (!m) continue
      if (m[1] !== stem) problems.push(`${file} loads ${m[1]}`)
      if (!fs.existsSync(path.join(SKILLS, m[1], 'SKILL.md'))) problems.push(`${file}: skill ${m[1]} missing`)
    }
    expect(problems).toEqual([])
  })

  it('ships the eight contract capabilities as both skill and command', () => {
    for (const name of CONTRACT) {
      expect(fs.existsSync(path.join(SKILLS, name, 'SKILL.md')), `skill ${name}`).toBe(true)
      expect(fs.existsSync(path.join(COMMANDS, `${name}.md`)), `command ${name}`).toBe(true)
      const fm = fs.readFileSync(path.join(SKILLS, name, 'SKILL.md'), 'utf-8').match(/^name:\s*(\S+)/m)
      expect(fm?.[1], `frontmatter name of ${name}`).toBe(name)
    }
  })

  it('states each capability\'s guarantees in its own text', () => {
    for (const [name, phrases] of Object.entries(GUARANTEES)) {
      const text = fs.readFileSync(path.join(SKILLS, name, 'SKILL.md'), 'utf-8')
      for (const phrase of phrases) expect(text, `${name}: ${phrase}`).toContain(phrase)
    }
  })

  it('publishes the capabilities table in the kit\'s own guidance file', () => {
    const agents = fs.readFileSync(path.join(HARNESS, '.agents', 'KIT.md'), 'utf-8')
    for (const name of CONTRACT) expect(agents).toContain(`\`${name}\``)
    expect(agents).toMatch(/unattended/)
    expect(agents).toMatch(/before the loop/i)
  })
})

// Feature 004 FR-015, 007 T187 (03 G6): the commands' old names were right but unguarded.
describe('no retired command name in shipped content', () => {
  it('finds neither /plan-goal nor /plan-apply in the payload or the installer', () => {
    const hits = []
    for (const root of [HARNESS, path.join(ROOT, 'cli')]) {
      for (const { file, rel } of walk(root)) {
        for (const m of fs.readFileSync(file, 'utf-8').matchAll(/\/?plan-(?:goal|apply)\b/g)) hits.push(`${rel}: ${m[0]}`)
      }
    }
    expect(hits).toEqual([])
  })
})

describe('no vendor prefix in shipped content', () => {
  it('finds none in the payload', () => {
    expect(brandHits(HARNESS)).toEqual([])
  })

  it('finds none in the installer source', () => {
    expect(brandHits(path.join(ROOT, 'cli'))).toEqual([])
  })

  it('finds none in the kit\'s own guidance and skills', () => {
    // The guidance moved to contributing/ with the restructure; skills/ was a stub, removed 01/12/2026.
    expect(brandHits(path.join(ROOT, 'contributing'))).toEqual([])
    for (const file of ['README.md', 'AGENTS.md']) {
      const text = fs.readFileSync(path.join(ROOT, file), 'utf-8')
      expect(text.match(/(?<![\w-])(?:pc|PC)-[\w*-]*/g) ?? [], file).toEqual([])
    }
  })
})
