// Static guarantees of the pipeline skill's unattended mode (feature 004,
// FR-003, FR-007, FR-011). The skill is prose a model follows, so the strongest
// static check is over the shell blocks it can show the model: nothing outside
// the files labelled interactive may offer a forbidden git operation. This test
// lives here and not inside the skill directory because syncSkillFiles copies
// every file of a skill into consumer repositories.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { INTERACTIVE_FILES, OUTCOME_LINE, REASON_TOKENS, fencedBlocks, forbiddenOperations, scanUnattendedPath } from '../support/plan-run-static.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SKILLS = path.resolve(__dirname, '../../payload/.agents/skills')
// One name: the old lookup over ['plan-run', 'plan-run'] was a rename's leftover (DEL-11).
const PIPELINE_DIR = path.join(SKILLS, 'plan-run')
if (!fs.existsSync(PIPELINE_DIR)) throw new Error(`no plan-run skill at ${PIPELINE_DIR}`)

const INTERACTIVE_LABEL = 'Interactive modes only'

function read(name) {
  return fs.readFileSync(path.join(PIPELINE_DIR, name), 'utf-8')
}

function markdownFiles() {
  return fs.readdirSync(PIPELINE_DIR).filter(f => f.endsWith('.md'))
}

describe('plan-run unattended path (static)', () => {
  it('ships the split reference files', () => {
    for (const name of ['SKILL.md', 'output-mode.md', 'output-interactive.md', 'output-unattended.md', 'outcome-line.md', 'failure-policy.md', 'branching.md']) {
      expect(fs.existsSync(path.join(PIPELINE_DIR, name)), name).toBe(true)
    }
    expect(fs.existsSync(path.join(PIPELINE_DIR, 'output.md'))).toBe(false)
  })

  it('offers no forbidden git operation outside the interactive files, in fenced or inline code', () => {
    const offenders = []
    for (const name of markdownFiles()) {
      if (INTERACTIVE_FILES.includes(name)) continue
      for (const hit of forbiddenOperations(read(name))) offenders.push(`${name}: ${hit}`)
    }
    expect(offenders).toEqual([])
  })

  it('finds nothing forbidden anywhere on the unattended path, phase skills included (FR-054)', () => {
    expect(scanUnattendedPath(SKILLS)).toEqual([])
  })

  it('labels every interactive file on its first line', () => {
    for (const name of INTERACTIVE_FILES) {
      const first = read(name).split(/\r?\n/).find(l => l.trim() !== '')
      expect(first, name).toContain(INTERACTIVE_LABEL)
    }
  })

  it('loads the interactive files only under the interactive condition', () => {
    const skill = read('SKILL.md')
    for (const name of INTERACTIVE_FILES) {
      const mentions = skill.split(/\r?\n/).filter(l => l.includes(name))
      expect(mentions.length, name).toBeGreaterThan(0)
      for (const line of mentions) expect(line, `${name}: ${line}`).toMatch(/[Ii]n interactive modes/)
    }
  })

  it('never names the shipping capability on the unattended path', () => {
    expect(read('output-unattended.md')).not.toMatch(/ops-ship/)
    const skill = read('SKILL.md')
    const unattendedLines = skill.split(/\r?\n/).filter(l => /unattended/i.test(l))
    for (const line of unattendedLines) expect(line).not.toMatch(/ops-ship/)
  })
})

describe('plan-run outcome line', () => {
  it('lists exactly the closed reason tokens in outcome-line.md', () => {
    const text = read('outcome-line.md')
    const listed = [...text.matchAll(/^- `([a-z-]+)`/gm)].map(m => m[1])
    expect(listed.sort()).toEqual([...REASON_TOKENS].sort())
  })

  it('uses only listed reason tokens anywhere in the skill', () => {
    const found = new Set()
    for (const name of markdownFiles()) {
      for (const m of read(name).matchAll(/reason=`?([a-z-]+)`?/g)) found.add(m[1])
    }
    const unknown = [...found].filter(t => !REASON_TOKENS.includes(t) && t !== 'token' && t !== '-')
    expect(unknown).toEqual([])
  })

  it('has a grammar that accepts the documented examples and rejects an unknown token', () => {
    expect(OUTCOME_LINE.test('outcome=succeeded phase=report change=add-login commits=3 reason=-')).toBe(true)
    expect(OUTCOME_LINE.test('outcome=failed phase=verify change=add-login commits=2 reason=verification-failed')).toBe(true)
    expect(OUTCOME_LINE.test('outcome=refused phase=none change=none commits=0 reason=mode-refused')).toBe(true)
    expect(OUTCOME_LINE.test('outcome=failed phase=verify change=x commits=1 reason=made-up')).toBe(false)
    const examples = fencedBlocks(read('outcome-line.md')).filter(b => b.info === 'text').flatMap(b => b.body.split('\n'))
      .filter(l => l.startsWith('outcome=') && !l.includes('<'))
    expect(examples.length).toBeGreaterThan(0)
    for (const line of examples) expect(line).toMatch(OUTCOME_LINE)
  })

  // Feature 007 T187 (03 G11): the checklist said `apply` where the grammar says `implement`, so a
  // model naming the phase it last ticked printed a line the kit's own grammar refuses.
  it('names every checklist phase as the grammar does', () => {
    const checklist = read('SKILL.md').match(/^`(explore · [^`]+)`$/m)[1].split(' · ')
    const phases = checklist.filter(item => item !== 'output')
    for (const phase of phases) expect(`outcome=failed phase=${phase} change=none commits=0 reason=no-tasks`).toMatch(OUTCOME_LINE)
    expect(read('SKILL.md')).not.toMatch(/\bapply\b/)
    expect(read('outcome-line.md')).toMatch(/`output` is a step, not a phase/)
  })

  // Feature 007 T187 (03 G13): "against the branch base" named no way to find it, and on a
  // detached HEAD a model may reach for origin/HEAD, which FR-010 forbids.
  it('tells repo-verify where the base is, from local refs', () => {
    const verify = fs.readFileSync(path.join(SKILLS, 'repo-verify', 'SKILL.md'), 'utf-8')
    expect(verify).toMatch(/`START_HEAD` when `plan-run` recorded one/)
    expect(verify).not.toMatch(/origin\/HEAD/)
    expect(read('SKILL.md')).toMatch(/START_HEAD="\$\(git rev-parse HEAD\)"/)
  })

  it('states the line is last in every mode', () => {
    expect(read('outcome-line.md')).toMatch(/last line/i)
    expect(read('output-unattended.md')).toMatch(/outcome=/)
    expect(read('output-interactive.md')).toMatch(/outcome=/)
  })
})
