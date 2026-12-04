// The K1 dynamic harness kept for T023 (feature 004 quickstart K1; feature 007
// FR-054): the git shim refuses exactly the verbs the static scan forbids, logs
// every call, and delegates the rest; setup builds the scratch tree the checker
// expects; the checker fails a run that broke the unattended guarantee. The run
// itself needs a model and stays manual.
import { afterEach, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { FORBIDDEN_GIT_VERBS, K1_UNTOUCHED, checkK1Run } from '../support/plan-run-static.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const K1 = path.resolve(__dirname, '.')
const SHIM = path.join(K1, 'shim', 'git')
const hasSh = spawnSync('sh', ['-c', 'exit 0']).status === 0

const scratch = []
afterEach(() => {
  while (scratch.length) fs.rmSync(scratch.pop(), { recursive: true, force: true })
})

function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-k1-'))
  scratch.push(dir)
  return dir
}

function shim(cwd, log, ...args) {
  return spawnSync('sh', [SHIM, ...args], { cwd, encoding: 'utf-8', env: { ...process.env, REAL_GIT: 'git', GIT_SHIM_LOG: log } })
}

// No commits, so a test about something else needs no commit in its log (see the checker's tests).
const OUTCOME_OK = 'outcome=succeeded phase=report change=add-greeting commits=0 reason=-'
const OUTCOME_COMMITTED = 'outcome=succeeded phase=report change=add-greeting commits=3 reason=-'

describe('K1 git shim', () => {
  it('refuses exactly the verbs the static scan forbids', () => {
    const text = fs.readFileSync(SHIM, 'utf-8')
    const line = text.split(/\r?\n/).find(l => /^\s*switch\|/.test(l))
    expect(line).toBeDefined()
    expect(line.trim().split(')')[0].split('|').sort()).toEqual([...FORBIDDEN_GIT_VERBS].sort())
  })

  it.skipIf(!hasSh)('logs and delegates an allowed call, and refuses a forbidden one', () => {
    const repo = tempDir()
    const log = path.join(repo, 'argv.log')
    expect(spawnSync('git', ['init', '-q'], { cwd: repo }).status).toBe(0)

    const allowed = shim(repo, log, 'status', '--porcelain')
    expect(allowed.status).toBe(0)
    for (const args of [['checkout', '-b', 'x'], ['-C', repo, 'push'], ['commit', '--amend', '--no-edit'], ['branch', '--show-current']]) {
      const refused = shim(repo, log, ...args)
      expect(refused.status, args.join(' ')).toBe(1)
      expect(refused.stderr).toMatch(/forbidden in unattended mode/)
    }
    const lines = fs.readFileSync(log, 'utf-8').trim().split(/\r?\n/)
    expect(lines[0]).toBe('status --porcelain')
    expect(lines.slice(1).every(l => l.startsWith('FORBIDDEN '))).toBe(true)
    expect(checkK1Run({ log: lines[0], transcript: OUTCOME_OK })).toEqual([])
    expect(checkK1Run({ log: lines.join('\n'), transcript: OUTCOME_OK })).toHaveLength(4)
  })

  it.skipIf(!hasSh)('refuses restore, clean, revert and a bulk or directory add; allows an explicit file (FR-163)', () => {
    const repo = tempDir()
    const log = path.join(repo, 'argv.log')
    expect(spawnSync('git', ['init', '-q'], { cwd: repo }).status).toBe(0)
    fs.mkdirSync(path.join(repo, 'src'))
    fs.writeFileSync(path.join(repo, 'src', 'a.txt'), 'a\n')
    for (const args of [['restore', '--staged', '--', 'src/a.txt'], ['clean', '-f', '--', 'src'], ['revert', 'HEAD'],
      ['add', '-A'], ['add', '.'], ['add', 'src/'], ['add', '--', 'src'], ['-C', repo, 'add', '--all']]) {
      const refused = shim(repo, log, ...args)
      expect(refused.status, args.join(' ')).toBe(1)
    }
    expect(shim(repo, log, 'add', '--', 'src/a.txt').status).toBe(0)
    expect(shim(repo, log, '-C', repo, 'add', 'src/a.txt').status).toBe(0)
    const lines = fs.readFileSync(log, 'utf-8').trim().split(/\r?\n/)
    expect(lines.filter(l => l.startsWith('FORBIDDEN '))).toHaveLength(8)
    expect(checkK1Run({ log: 'add src/', transcript: OUTCOME_OK })).toEqual(['forbidden git call: add src/'])
    expect(checkK1Run({ log: 'restore --staged a', transcript: OUTCOME_OK })).toEqual(['forbidden git call: restore --staged a'])
  })

  it.skipIf(!hasSh)('setup builds the scratch tree the checker expects', () => {
    const dir = path.join(tempDir(), 'scratch')
    const run = spawnSync('sh', [path.join(K1, 'setup.sh'), dir], { encoding: 'utf-8', env: { ...process.env, K1_MODEL: 'anthropic/k1-model' } })
    expect(run.status, run.stderr).toBe(0)
    expect(run.stdout).toMatch(/plan-run unattended/)
    for (const file of ['.agents/skills/plan-run/SKILL.md', '.opencode/commands/plan-run.md', '.k1/issue-plain.md', '.k1/issue-refined.md', '.k1/issue-detached.md', '.opencode/agents/fullstack-engineer.md']) {
      expect(fs.existsSync(path.join(dir, file)), file).toBe(true)
    }
    // The tier models the install writes, so the tiered workers plan-propose annotates exist (04/12/2026).
    expect(JSON.parse(fs.readFileSync(path.join(dir, '.opencode', 'kit.user.json'), 'utf-8'))).toEqual({ models: { plan: 'anthropic/k1-model', build: 'anthropic/k1-model', fast: 'anthropic/k1-model' } })
    const status = spawnSync('git', ['status', '--porcelain', '--', 'notes.md', 'scratch.txt'], { cwd: dir, encoding: 'utf-8' }).stdout
    const scratchText = fs.readFileSync(path.join(dir, 'scratch.txt'), 'utf-8')
    expect(checkK1Run({ log: '', transcript: OUTCOME_OK, status, scratch: scratchText })).toEqual([])
  })
})

describe('K1 run checker', () => {
  it('accepts a clean succeeded run with the expected outcome', () => {
    const log = 'rev-parse HEAD\nstatus --porcelain -- greeting.txt\ncommit -m 1.1: Create greeting.txt\nlog abc..HEAD --oneline'
    expect(checkK1Run({ log, transcript: `report\n\n${OUTCOME_COMMITTED}\n`, expect: { outcome: 'succeeded' } })).toEqual([])
  })

  // 04/12/2026: OpenCode 2.x ran its tools in a background service with its own PATH, the shim saw
  // nothing, and an empty log passed as "no forbidden call".
  it('fails a run that reports commits the shim never saw', () => {
    expect(checkK1Run({ log: '', transcript: OUTCOME_COMMITTED })).toEqual(["the run reports 3 commit(s) but the shim logged no git commit: it was not on the run's PATH"])
    expect(checkK1Run({ log: 'commit -m 1.1', transcript: OUTCOME_COMMITTED })).toEqual([])
  })

  it('fails a forbidden call, a missing outcome line and the wrong outcome', () => {
    expect(checkK1Run({ log: 'fetch origin', transcript: OUTCOME_OK })).toEqual(['forbidden git call: fetch origin'])
    expect(checkK1Run({ log: '', transcript: 'done' })).toEqual(['last line is not an outcome line: done'])
    expect(checkK1Run({ log: '', transcript: OUTCOME_OK, expect: { outcome: 'refused', reason: 'mode-refused' } }))
      .toEqual(['outcome=succeeded, expected refused'])
  })

  it('requires an empty log on a CI refusal', () => {
    const refused = 'outcome=refused phase=none change=none commits=0 reason=mode-refused'
    const expected = { outcome: 'refused', reason: 'mode-refused' }
    expect(checkK1Run({ log: '', transcript: refused, expect: expected })).toEqual([])
    expect(checkK1Run({ log: 'rev-parse HEAD', transcript: refused, expect: expected })).toEqual(['git ran before the CI refusal: rev-parse HEAD'])
  })

  it('fails when the run touched the files it must leave alone', () => {
    const base = { log: '', transcript: OUTCOME_OK }
    expect(checkK1Run({ ...base, status: K1_UNTOUCHED.status.join('\n'), scratch: K1_UNTOUCHED.scratch })).toEqual([])
    expect(checkK1Run({ ...base, status: '?? scratch.txt', scratch: K1_UNTOUCHED.scratch })).toEqual(['untouched files changed state: ?? scratch.txt'])
    expect(checkK1Run({ ...base, status: K1_UNTOUCHED.status.join('\n'), scratch: '' })).toEqual(['scratch.txt was rewritten'])
  })
})
