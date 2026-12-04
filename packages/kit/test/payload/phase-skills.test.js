// The phase skills the pipeline loads in unattended mode must not offer a
// forbidden git operation in the sections that mode reaches (feature 004,
// FR-010). Interactive-only sections are excluded by heading. Since feature 007
// FR-054 the scan covers inline code as well as fenced blocks, and every file of
// every phase skill, not only SKILL.md; the seeded tests prove it would fail.
import { afterEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { EXTERNAL_SKILLS_ON_UNATTENDED_PATH, UNATTENDED_PHASE_SKILLS, externalSkillLoads, forbiddenOperations, inlineSpans, scanUnattendedPath } from '../support/plan-run-static.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SKILLS = path.resolve(__dirname, '../../payload/.agents/skills')

// [SKILL.md, heading that starts the interactive-only tail, if any]
const PHASE_SKILLS = UNATTENDED_PHASE_SKILLS.map(({ name, cut }) => [path.join(SKILLS, name, 'SKILL.md'), cut])

function autonomousPortion(text, cutHeading) {
  if (!cutHeading) return text
  const at = text.indexOf(cutHeading)
  return at === -1 ? text : text.slice(0, at)
}

const scratch = []
afterEach(() => {
  while (scratch.length) fs.rmSync(scratch.pop(), { recursive: true, force: true })
})

function seededCopy() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-unattended-'))
  scratch.push(root)
  for (const name of ['plan-run', ...UNATTENDED_PHASE_SKILLS.map(s => s.name)]) {
    fs.cpSync(path.join(SKILLS, name), path.join(root, name), { recursive: true })
  }
  return root
}

function append(root, relative, text) {
  fs.appendFileSync(path.join(root, relative), `\n${text}\n`)
}

describe('phase skills on the unattended path', () => {
  it.each(PHASE_SKILLS)('%s offers no forbidden git operation', (file, cutHeading) => {
    expect(fs.existsSync(file)).toBe(true)
    const text = autonomousPortion(fs.readFileSync(file, 'utf-8'), cutHeading)
    expect(forbiddenOperations(text)).toEqual([])
  })

  it('scans every markdown file of every phase skill, not only SKILL.md', () => {
    const extra = UNATTENDED_PHASE_SKILLS.flatMap(({ name }) =>
      fs.readdirSync(path.join(SKILLS, name)).filter(f => f.endsWith('.md') && f !== 'SKILL.md').map(f => `${name}/${f}`))
    expect(extra).toEqual(expect.arrayContaining(['plan-propose/task-annotation.md']))
    expect(scanUnattendedPath(SKILLS)).toEqual([])
  })

  it('archive autonomous mode never consults the remote default branch', () => {
    const [file, cut] = PHASE_SKILLS[4]
    const text = autonomousPortion(fs.readFileSync(file, 'utf-8'), cut)
    expect(text).not.toMatch(/origin\/HEAD/)
    expect(text).toMatch(/current HEAD|current branch/)
  })

  it('implement skips its branch step when the caller passes start_from: load-plan', () => {
    const text = fs.readFileSync(PHASE_SKILLS[2][0], 'utf-8')
    expect(text).toMatch(/start_from: load-plan/)
    expect(text).toMatch(/detached/)
  })
})

// Feature 007 T213 (03 G14): a skill the kit does not ship is outside the scan above, so the
// unattended path may hand a step only to the declared OpenSpec skills, and archive to none.
describe('skills outside the kit on the unattended path', () => {
  it('loads only the declared OpenSpec skills, and archive loads none', () => {
    const loads = externalSkillLoads(SKILLS)
    expect([...new Set(loads.map(l => l.split('@')[1]))].sort()).toEqual(EXTERNAL_SKILLS_ON_UNATTENDED_PATH)
    expect(loads.filter(l => l.startsWith('plan-archive/'))).toEqual([])
    const [file, cut] = PHASE_SKILLS[4]
    expect(autonomousPortion(fs.readFileSync(file, 'utf-8'), cut)).toMatch(/openspec archive "<change-id>" -y/)
  })

  it('fails on a load of a skill the kit does not ship, seeded on the unattended path', () => {
    const root = seededCopy()
    // In the interactive tail it is allowed; before the cut it is not.
    append(root, 'plan-archive/SKILL.md', 'Prefer the `@openspec-archive-change` skill.')
    expect(externalSkillLoads(root).filter(l => l.startsWith('plan-archive/'))).toEqual([])
    const head = path.join(root, 'plan-archive', 'SKILL.md')
    const text = fs.readFileSync(head, 'utf-8')
    fs.writeFileSync(head, text.replace('## Modes', 'Prefer the `@openspec-archive-change` skill if it is available.\n\n## Modes'))
    expect(externalSkillLoads(root)).toContain('plan-archive/SKILL.md: @openspec-archive-change')
    append(root, 'plan-run/output-unattended.md', 'Then load `@some-vendor-skill` and follow it.')
    expect(externalSkillLoads(root)).toContain('plan-run/output-unattended.md: @some-vendor-skill')
  })

  it('counts a kit-shipped skill as inside the kit', () => {
    expect(externalSkillLoads(SKILLS).some(l => l.endsWith('@guardrails-generic'))).toBe(false)
  })
})

describe('the widened scan (FR-054)', () => {
  it('reads inline code outside fences only', () => {
    const text = 'Run `git status` then ``git log --oneline``.\n```bash\ngit push\n```\nAfter `x`.'
    expect(inlineSpans(text).map(s => s.body)).toEqual(['git status', 'git log --oneline', 'x'])
  })

  it('flags a forbidden operation in inline code and leaves prose alone', () => {
    expect(forbiddenOperations('Then run `git fetch origin` to refresh.')).toEqual(['line 1: git fetch'])
    expect(forbiddenOperations('It never pushes; do not git push here.')).toEqual([])
  })

  it('allows an inline mention only on a line guarded by start_from: load-plan', () => {
    expect(forbiddenOperations('Create a branch: `git switch -c feature/x`. (Skip when the caller passed `start_from: load-plan`.)')).toEqual([])
    expect(forbiddenOperations('Create a branch: `git switch -c feature/x`.')).toEqual(['line 1: git switch'])
  })

  it('fails on a violation seeded in inline code of plan-run', () => {
    const root = seededCopy()
    expect(scanUnattendedPath(root)).toEqual([])
    append(root, 'plan-run/output-unattended.md', 'Before reporting, run `git stash push -u` to tidy up.')
    expect(scanUnattendedPath(root)).toEqual([expect.stringMatching(/^plan-run\/output-unattended\.md: line \d+: git stash$/)])
  })

  it('fails on a violation seeded in a phase skill file other than SKILL.md', () => {
    const root = seededCopy()
    append(root, 'plan-propose/task-annotation.md', 'Refresh first: `git pull origin main`.')
    expect(scanUnattendedPath(root)).toEqual([expect.stringMatching(/^plan-propose\/task-annotation\.md: line \d+: git pull$/)])
  })

  it('fails on a fenced violation seeded in a phase skill, and on a missing phase skill', () => {
    const root = seededCopy()
    append(root, 'repo-verify/SKILL.md', '```bash\ngit reset --hard HEAD\n```')
    expect(scanUnattendedPath(root)).toEqual(['repo-verify/SKILL.md: fenced: git reset'])
    fs.rmSync(path.join(root, 'plan-explore'), { recursive: true })
    expect(scanUnattendedPath(root)).toContain('plan-explore: missing')
  })

  it('fails on a restore, a clean or a revert seeded in the implement phase (FR-163)', () => {
    const root = seededCopy()
    append(root, 'plan-implement/SKILL.md', 'On error: `git restore --source=HEAD --staged --worktree -- src/a.ts && git clean -f -- src/`.')
    append(root, 'plan-propose/task-annotation.md', '```bash\ngit revert --no-edit HEAD\n```')
    const found = scanUnattendedPath(root)
    expect(found).toHaveLength(2)
    expect(found).toEqual(expect.arrayContaining([
      expect.stringMatching(/^plan-implement\/SKILL\.md: line \d+: git restore$/),
      'plan-propose/task-annotation.md: fenced: git revert',
    ]))
    expect(forbiddenOperations('Then `git clean -fd`.')).toEqual(['line 1: git clean'])
  })

  it('fails on staging everything or a directory, and allows explicit files (FR-163)', () => {
    const root = seededCopy()
    append(root, 'plan-run/SKILL.md', '```bash\ngit add openspec/changes/ && git commit -m "archive"\n```')
    expect(scanUnattendedPath(root)).toEqual(['plan-run/SKILL.md: fenced: git add openspec/changes/'])
    for (const bulk of ['git add -A', 'git add .', 'git add --all && git commit', 'git add -u', 'git add -- src/ README.md']) {
      expect(forbiddenOperations(`Run \`${bulk}\`.`), bulk).toHaveLength(1)
    }
    for (const explicit of ['git add -- src/a.ts README.md && git commit -m "x"', 'git add <each listed file>', 'git add src/.eslintrc']) {
      expect(forbiddenOperations(`Run \`${explicit}\`.`), explicit).toEqual([])
    }
  })

  it('still ignores the interactive tail of plan-archive and the interactive plan-run files', () => {
    const root = seededCopy()
    append(root, 'plan-archive/SKILL.md', 'Then `git push origin main`.')
    append(root, 'plan-run/branching.md', 'Then `git switch main`.')
    expect(scanUnattendedPath(root)).toEqual([])
  })
})
