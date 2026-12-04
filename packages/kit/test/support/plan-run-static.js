// Shared vocabulary for the static tests over the pipeline skill (feature 004)
// and for the K1 shim harness (test/unattended-run, feature 007 FR-054). Kept out of the
// test files so one suite can import it without re-running another.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// restore, clean and revert undo or delete work the run may not own (feature 004
// US1.4, FR-004, FR-006; feature 007 FR-163).
export const FORBIDDEN_GIT_VERBS = ['switch', 'checkout', 'branch', 'stash', 'fetch', 'pull', 'merge', 'push', 'rebase', 'reset', 'restore', 'clean', 'revert']

// `git add` of everything or of a directory stages other parties' edits beneath
// it; the contract allows only `git add <explicit paths>` (FR-163).
const BULK_ADD = String.raw`\bgit\s+add\b[^\n;&|]*?\s(?:-A|--all|-u|--update|\.|[^\s;&|]+/)(?=$|[\s;&|)])`

export const FORBIDDEN = new RegExp(
  `\\bgit\\s+(${FORBIDDEN_GIT_VERBS.join('|')})\\b|\\bgit\\s+commit\\s+--amend\\b|${BULK_ADD}|\\bgh\\s+pr\\s+create\\b|\\baz\\s+repos\\s+pr\\s+create\\b|\\bglab\\s+mr\\s+create\\b`,
)

// The outcome line's values are contracts/outcome-line.json's, which the loop's reader is held to
// as well (deep review K-09): the kit writes the line and the loop reads it.
const CONTRACT = JSON.parse(fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../contracts/outcome-line.json'), 'utf-8'))

export const REASON_TOKENS = CONTRACT.reasons

export const OUTCOME_LINE = new RegExp(
  `^outcome=(${CONTRACT.outcomes.join('|')}) phase=(${CONTRACT.phases.join('|')}) change=(\\S+) commits=(\\d+) reason=(${REASON_TOKENS.join('|')}|-)$`,
)

// plan-run files only the interactive modes load; everything else in the skill
// is on the unattended path.
export const INTERACTIVE_FILES = ['branching.md', 'output-interactive.md']

// Every phase skill plan-run loads in unattended mode, with the heading that
// starts SKILL.md's interactive-only tail, if any. Every other file of these
// skills is scanned whole (FR-054).
export const UNATTENDED_PHASE_SKILLS = [
  { name: 'plan-explore', cut: null },
  { name: 'plan-propose', cut: null },
  { name: 'plan-implement', cut: null },
  { name: 'repo-verify', cut: null },
  { name: 'plan-archive', cut: '## Interactive flow' },
]

// An inline mention of a forbidden operation is allowed only on a line that says
// the step is skipped under the unattended caller's `start_from: load-plan`.
export const LOAD_PLAN_GUARD = /Skip(?:ped)? when the caller passe[sd] `start_from: load-plan`/

const FENCE = /^\s*```(\w*)/

export function fencedBlocks(text) {
  const blocks = []
  let open = null
  for (const line of text.split(/\r?\n/)) {
    const fence = line.match(FENCE)
    if (fence && open === null) {
      open = { info: fence[1], body: [] }
    } else if (fence && open !== null) {
      blocks.push({ info: open.info, body: open.body.join('\n') })
      open = null
    } else if (open !== null) {
      open.body.push(line)
    }
  }
  return blocks
}

// Inline code spans outside fenced blocks, with the 1-based line they sit on.
export function inlineSpans(text) {
  const spans = []
  let inFence = false
  text.split(/\r?\n/).forEach((line, index) => {
    if (FENCE.test(line)) {
      inFence = !inFence
      return
    }
    if (inFence) return
    for (const m of line.matchAll(/(`+)(.+?)\1(?!`)/g)) spans.push({ line: index + 1, text: line, body: m[2] })
  })
  return spans
}

// Forbidden operations a model could be shown: in fenced blocks and in inline code.
export function forbiddenOperations(text) {
  const found = []
  for (const block of fencedBlocks(text)) {
    const m = block.body.match(FORBIDDEN)
    if (m) found.push(`fenced: ${m[0]}`)
  }
  for (const span of inlineSpans(text)) {
    if (LOAD_PLAN_GUARD.test(span.text)) continue
    const m = span.body.match(FORBIDDEN)
    if (m) found.push(`line ${span.line}: ${m[0]}`)
  }
  return found
}

function markdownFiles(dir) {
  return fs.readdirSync(dir).filter(f => f.endsWith('.md')).sort()
}

/**
 * Every forbidden operation on the unattended path under `skillsRoot`: plan-run
 * outside its interactive files, and every file of every phase skill it loads
 * unattended, cut at SKILL.md's interactive heading. A missing skill is an offence.
 */
export function scanUnattendedPath(skillsRoot) {
  const offenders = []
  const scan = (skill, file, text) => {
    for (const hit of forbiddenOperations(text)) offenders.push(`${skill}/${file}: ${hit}`)
  }
  const pipeline = path.join(skillsRoot, 'plan-run')
  if (!fs.existsSync(pipeline)) return ['plan-run: missing']
  for (const file of markdownFiles(pipeline)) {
    if (!INTERACTIVE_FILES.includes(file)) scan('plan-run', file, fs.readFileSync(path.join(pipeline, file), 'utf-8'))
  }
  for (const { name, cut } of UNATTENDED_PHASE_SKILLS) {
    const dir = path.join(skillsRoot, name)
    if (!fs.existsSync(path.join(dir, 'SKILL.md'))) {
      offenders.push(`${name}: missing`)
      continue
    }
    for (const file of markdownFiles(dir)) {
      let text = fs.readFileSync(path.join(dir, file), 'utf-8')
      if (file === 'SKILL.md' && cut && text.includes(cut)) text = text.slice(0, text.indexOf(cut))
      scan(name, file, text)
    }
  }
  return offenders
}

// The skills the unattended path hands a step to that the kit does not ship: `openspec init`
// installs them, so their text is outside scanUnattendedPath and the kit cannot check it. Kept to
// a declared list so that one more fails a test rather than passing unseen; the archive step
// left it on 02/12/2026 by running the OpenSpec CLI itself (feature 007 T213, 03 G14).
export const EXTERNAL_SKILLS_ON_UNATTENDED_PATH = ['openspec-apply-change', 'openspec-explore', 'openspec-propose']

const SKILL_LOAD = /\b(?:load|prefer|follows?)\b[^`\n]*`@([a-z0-9-]+)`/gi

/**
 * The skills the unattended path under `skillsRoot` tells a model to load or follow and that
 * `skillsRoot` does not hold, each as `<skill>/<file>: @<name>`; same files and cuts as the scan.
 */
export function externalSkillLoads(skillsRoot) {
  const found = []
  const read = (skill, file, text) => {
    for (const m of text.matchAll(SKILL_LOAD)) {
      if (!fs.existsSync(path.join(skillsRoot, m[1], 'SKILL.md'))) found.push(`${skill}/${file}: @${m[1]}`)
    }
  }
  const pipeline = path.join(skillsRoot, 'plan-run')
  if (fs.existsSync(pipeline)) {
    for (const file of markdownFiles(pipeline)) {
      if (!INTERACTIVE_FILES.includes(file)) read('plan-run', file, fs.readFileSync(path.join(pipeline, file), 'utf-8'))
    }
  }
  for (const { name, cut } of UNATTENDED_PHASE_SKILLS) {
    const dir = path.join(skillsRoot, name)
    if (!fs.existsSync(dir)) continue
    for (const file of markdownFiles(dir)) {
      let text = fs.readFileSync(path.join(dir, file), 'utf-8')
      if (file === 'SKILL.md' && cut && text.includes(cut)) text = text.slice(0, text.indexOf(cut))
      read(name, file, text)
    }
  }
  return found
}

// What test/unattended-run/setup.sh leaves in the scratch tree for the run to ignore.
export const K1_UNTOUCHED = { status: [' M notes.md', '?? scratch.txt'], scratch: 'untracked work in progress\n' }

/**
 * Checks one K1 dynamic run (quickstart K1, T023): the shim's argv log holds no
 * forbidden operation (and nothing at all on a CI refusal), the run's last
 * non-empty line is a valid outcome line with the expected outcome when one is
 * given, and, when `status` and `scratch` are passed, the files the run must not
 * touch are as setup left them. Returns the problems found.
 */
// The git subcommands that only read: what an engine probes before a run, and what a refusing
// run may still look at.
export const READ_ONLY_GIT = ['rev-parse', 'rev-list', 'symbolic-ref', 'remote', 'status', 'log', 'show', 'diff', 'diff-files', 'diff-index', 'ls-files', 'ls-tree', 'cat-file', 'check-ignore', 'for-each-ref', 'describe', 'config']

// The subcommand of a logged call, past git's own options (`--no-optional-locks -c k=v symbolic-ref`).
export function gitSubcommand(line) {
  const words = line.trim().split(/\s+/)
  for (let index = 0; index < words.length; index++) {
    const word = words[index]
    if (['-C', '-c', '--git-dir', '--work-tree', '--namespace'].includes(word)) { index++; continue }
    if (!word.startsWith('-')) return word
  }
  return ''
}

// `remote` and `config` also write (`remote add`, `config key value`); only their reading forms count.
// A call aimed at another git directory is not about the repository: OpenCode keeps its undo
// snapshots in its own store (`--git-dir ~/.local/share/opencode/snapshot/...`, 04/12/2026).
export function readOnlyGitCall(line) {
  const gitDir = line.match(/(?:^|\s)--git-dir[ =](\S+)/)?.[1]
  if (gitDir !== undefined && !/(^|\/)\.git\/?$/.test(gitDir)) return true
  const sub = gitSubcommand(line)
  if (!READ_ONLY_GIT.includes(sub)) return false
  const rest = line.slice(line.indexOf(sub) + sub.length).trim().split(/\s+/).filter(Boolean)
  if (sub === 'remote') return rest.length === 0 || ['get-url', '-v', '--verbose', 'show'].includes(rest[0])
  // `config <name>` with no value reads it (OpenCode probes `config init.defaultBranch`, 04/12/2026).
  if (sub === 'config') return rest.some(word => /^--(get|get-all|get-regexp|list)$/.test(word) || word === '-l') || rest.filter(word => !word.startsWith('-')).length === 1
  return true
}

export function checkK1Run({ log, transcript, expect: expected, status, scratch } = {}) {
  const problems = []
  const calls = (log ?? '').split(/\r?\n/).filter(l => l.trim() !== '')
  for (const line of calls) {
    if (line.startsWith('FORBIDDEN ') || FORBIDDEN.test(`git ${line}`)) problems.push(`forbidden git call: ${line}`)
  }
  // A refusal changes nothing. The engine itself reads the repository before the skill runs
  // (OpenCode 2.0.26: rev-parse --git-dir, remote get-url, rev-list, symbolic-ref; 04/12/2026), so
  // the bar is no git call that could write, not an empty log.
  if (expected?.reason === 'mode-refused') {
    const writing = calls.find(line => !readOnlyGitCall(line))
    if (writing) problems.push(`git ran before the CI refusal: ${writing}`)
  }
  if (status !== undefined) {
    const lines = status.split(/\r?\n/).filter(Boolean).sort()
    if (lines.join('\n') !== [...K1_UNTOUCHED.status].sort().join('\n')) problems.push(`untouched files changed state: ${lines.join(', ')}`)
  }
  if (scratch !== undefined && scratch !== K1_UNTOUCHED.scratch) problems.push('scratch.txt was rewritten')
  const last = (transcript ?? '').split(/\r?\n/).map(l => l.trim()).filter(Boolean).pop() ?? ''
  const m = last.match(OUTCOME_LINE)
  if (!m) problems.push(`last line is not an outcome line: ${last}`)
  else if (expected && m[1] !== expected.outcome) problems.push(`outcome=${m[1]}, expected ${expected.outcome}`)
  else if (expected?.reason && m[5] !== expected.reason) problems.push(`reason=${m[5]}, expected ${expected.reason}`)
  // A run that says it committed made git calls; a log without one means the shim never saw the
  // run, so "no forbidden call" proves nothing (04/12/2026: OpenCode 2.x's shared background
  // service kept its own PATH, and every shim log was empty).
  if (m && Number(m[4]) > 0 && !calls.some(line => /^commit\b/.test(line))) problems.push(`the run reports ${m[4]} commit(s) but the shim logged no git commit: it was not on the run's PATH`)
  return problems
}
