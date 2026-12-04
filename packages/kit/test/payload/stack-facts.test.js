// Feature 004, FR-031, and feature 009 FR-038: the skills that reason about how a repository runs or
// is laid out state no package manager, framework or file layout as a fact about a consumer; those
// facts are the repository's own. Examples are allowed only inside fenced blocks whose info string
// is `text example`.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { fencedBlocks } from '../support/plan-run-static.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SKILLS = path.resolve(__dirname, '../../payload/.agents/skills')

const STACK_FACTS = /\bpnpm\b|\bnpm run\b|\byarn\b|Next\.js|pages\/\*\*|app\/\*\*\/page|mock-sso|\bplaywright-cli\b/g

function withoutExamples(text) {
  let out = text
  for (const block of fencedBlocks(text)) {
    if (block.info === 'text example' || /^text\s+example/.test(block.info)) out = out.replace(block.body, '')
  }
  return out
}

describe.each(['plan-verification', 'repo-initialise'])('%s states no stack fact', name => {
  it('outside labelled examples', () => {
    const text = fs.readFileSync(path.join(SKILLS, name, 'SKILL.md'), 'utf-8')
    const hits = [...withoutExamples(text).matchAll(STACK_FACTS)].map(m => m[0])
    expect(hits).toEqual([])
  })
})

describe('plan-verification takes the app\'s facts from the repository', () => {
  it('reads them from AGENTS.md and what it routes to, and keeps no copy of its own', () => {
    const text = fs.readFileSync(path.join(SKILLS, 'plan-verification', 'SKILL.md'), 'utf-8')
    expect(text).toContain('`AGENTS.md` and the documents it routes to')
    expect(text).not.toMatch(/KIT-PROJECT-/)
  })
})

describe('the onboarding set drafts in a pull request and never overwrites', () => {
  it.each(['repo-initialise', 'make-architecture', 'make-design', 'make-guardrails'])('%s', name => {
    const text = fs.readFileSync(path.join(SKILLS, name, 'SKILL.md'), 'utf-8')
    expect(text).toMatch(/never replace or delete it/)
    expect(text).toMatch(/pull request/)
  })
})
