import os from 'node:os'
import path from 'node:path'
import { StepError } from './errors.js'

/**
 * Every kit path that lands in a served repository, in one place.
 *
 * These filenames are a contract with every repository the kit is installed in: the CLI writes
 * them, and the OpenCode plugins in payload/.opencode/plugins/ read them back at run time, so a
 * name changed here changes there too. The project's config and the managed-file manifest are
 * engine-neutral and live in .agents/; the per-developer override and the subagent run state are
 * OpenCode's and live in .opencode/. They were harness*.json in .opencode/ until 01/12/2026, and
 * `update` moves an older install's files to these names (deep review R1, no aliases).
 */
export const OPENCODE_DIR = '.opencode'

/** The engine-neutral kit directory every engine reads its skills and commands from. */
export const AGENTS_DIR = '.agents'

/** Project config written by the metadata step. */
export const CONFIG_FILE = 'kit.json'

/** Per-developer model override, gitignored, never committed. */
export const USER_CONFIG_FILE = 'kit.user.json'

/** Hashes of every managed file, so `update` can detect local edits. */
export const MANIFEST_FILE = 'kit-managed.json'

/** Live subagent wave state, owned by the subagent-monitor plugin. */
export const RUN_STATE_FILE = 'kit-run.json'

/** Names `.opencode/.gitignore` must cover. Mirrored in payload/.opencode/_gitignore. */
export const IGNORED_ENTRIES = [
  'node_modules',
  RUN_STATE_FILE,
  USER_CONFIG_FILE,
  'source-roots.json',
  // The scratch directory every engine's refusals send work to (`.agents/hooks/refusals.mjs`);
  // without it a run's scratch files reached a commit (deep review D12, 01/12/2026).
  '.tmp/',
  'tmp/',
  '*-engineer.*.md',
  // Regenerated from fullstack-engineer.md by subagent-tiers every startup.
  'agents/build.md',
  'agents/plan.md',
]

/**
 * Names an older kit ignored and this one must not (feature 007 DEL-17 follow-up).
 *
 * The manifest is what lets `update` tell a file nobody edited from one somebody did. Ignored,
 * it existed only on the machine that installed, so `update` from any other clone -- a teammate's,
 * a CI job's -- found no record, treated every managed file as edited and refreshed nothing,
 * while reporting success. Committed, every clone sees the same record.
 */
export const OBSOLETE_IGNORED_ENTRIES = [MANIFEST_FILE, 'harness-managed.json', 'harness.user.json', 'harness-run.json']

/** Files an older kit wrote under their harness names, and where each now lives (01/12/2026). */
export const RENAMED_FILES = [
  ['.opencode/harness.json', '.agents/kit.json'],
  ['.opencode/harness-managed.json', '.agents/kit-managed.json'],
  ['.opencode/harness.user.json', '.opencode/kit.user.json'],
  ['.opencode/harness-run.json', '.opencode/kit-run.json'],
]

/**
 * The lines `.opencode/.gitignore` should hold: what it has, plus what the kit requires, less
 * what an older kit added and this one must not ignore. Order kept, duplicates dropped.
 */
export function mergeIgnoreLines(existing, required = IGNORED_ENTRIES) {
  const trimmed = existing.map(line => line.trim()).filter(Boolean)
  return Array.from(new Set([...trimmed, ...required])).filter(line => !OBSOLETE_IGNORED_ENTRIES.includes(line))
}

/**
 * Payload paths an earlier kit shipped and this one does not, forward-slash and relative to
 * the project root; a directory stands for every file under it. `update` removes one only
 * when the manifest shows every file unedited, and reports the rest as kept (feature 009
 * FR-031). Add a path here in the commit that stops shipping it.
 */
/**
 * Retired paths the onboarding set now writes as the repository's own knowledge: the kit once
 * shipped a template `guardrails-project`, and `make-guardrails` generates one per repository.
 * With no record in the manifest, such a path is the repository's, not a leftover, so `update`
 * neither removes nor reports it, which kept `update --check` red on every onboarded repository
 * (deep review D4, 01/12/2026). A copy the kit did record is still retired as usual.
 */
export const REPOSITORY_OWNED_WHEN_UNRECORDED = ['.agents/skills/guardrails-project']

export const RETIRED_PATHS = [
  // Moved to .agents/scripts/ on 01/12/2026: it runs under every engine, not only OpenCode.
  '.opencode/scripts/diff-budget.mjs',
  '.agents/skills/browser-automation',
  '.agents/skills/guardrails-project',
  '.agents/skills/make-engineer',
  '.agents/skills/make-evidence-scaffold',
  '.agents/skills/make-merge-risk-assess',
  '.agents/skills/make-user-model',
  '.agents/skills/ops-evidence',
  '.agents/skills/ops-ship',
  '.agents/skills/plan-quick',
  '.agents/skills/repo-help',
  '.agents/skills/repo-onboard',
  '.agents/skills/userstory',
  '.agents/skills/plan-implement/simple-mode.md',
  '.opencode/commands/make-engineer.md',
  '.opencode/commands/make-evidence-scaffold.md',
  '.opencode/commands/make-user-model.md',
  '.opencode/commands/ops-backlog.md',
  '.opencode/commands/ops-evidence.md',
  '.opencode/commands/ops-review.md',
  '.opencode/commands/ops-ship.md',
  '.opencode/commands/plan-quick.md',
  '.opencode/commands/repo-help.md',
  '.opencode/commands/repo-onboard.md',
]

/**
 * The optional onboarding set (feature 009 FR-040): skills, each with a command of its name, that
 * draft a repository's own documents for a person to review. Installed only by `onboard`, and kept
 * current by `update` once a project has them; the loop never calls them.
 */
/** The engines the kit can install for (feature 011; chosen per repository since 01/12/2026). */
export const ENGINE_IDS = ['opencode', 'claude']

/** The engine a payload path belongs to, or null for the engine-neutral canonical files. */
export function engineOf(relativePath) {
  const p = relativePath.split(path.sep).join('/')
  if (p === 'opencode.jsonc' || p === '.opencode' || p.startsWith('.opencode/')) return 'opencode'
  if (p === '.claude' || p.startsWith('.claude/')) return 'claude'
  return null
}

/**
 * Whether a repository that chose `engines` gets this payload path. Unset `engines` (a config
 * written before the choice existed) means every engine (deep review R1, K-01).
 */
export function forEngines(relativePath, engines) {
  const engine = engineOf(relativePath)
  return engine === null || !Array.isArray(engines) || engines.includes(engine)
}

export const ONBOARDING_SKILLS = ['repo-initialise', 'make-architecture', 'make-design', 'make-guardrails']

// Shipped skills the kit patches in place after copying them (platform fragments,
// guardrail sections, the repo-initialise skips), so the installed file never equals
// the shipped one. The manifest records the installed, patched hash; update refreshes
// a marker skill only when every file still has that hash, and otherwise keeps it and
// says so. Preserving them unconditionally meant capability fixes, plan-archive's
// included, never reached an existing consumer (feature 007 KIT-03).
export const MARKER_SKILLS = new Set([
  'guardrails-generic',
  'plan-archive',
])

/**
 * The payload files that are seeds rather than the kit's (feature 004 FR-029's "generatable"):
 * written when the project has none, then the project's, or completed by another step; `update`
 * never refreshes one. Each says who completes it.
 */
export const GENERATABLE_PATHS = new Map([
  ['opencode.jsonc', "the project's OpenCode configuration; patchOpencodeJson adds the kit's keys"],
  ['openspec/config.yaml', "OpenSpec's project configuration, which the project fills in"],
  ['skills-lock.json', "the third-party skills lock the optimisation tools add to"],
  ['.opencode/_gitignore', "merged into .opencode/.gitignore by the copy step, then removed"],
  ['.opencode/package.json', "the plugins' dependencies; patchOpencodePackage adds the kit's"],
  ['.opencode/tui.json', "the TUI configuration opencode-quota adds to"],
])

export function configPath(cwd) {
  return path.join(cwd, AGENTS_DIR, CONFIG_FILE)
}

export function userConfigPath(cwd) {
  return path.join(cwd, OPENCODE_DIR, USER_CONFIG_FILE)
}

export function manifestPath(cwd) {
  return path.join(cwd, AGENTS_DIR, MANIFEST_FILE)
}

/**
 * The project a step works in. A command reads the working directory once and passes it in as
 * `ctx.cwd`; a step never reads `process.cwd()` itself, so it can be run against any folder and
 * touches only that one (feature 007 T214).
 */
export function projectDir(cwd) {
  if (typeof cwd !== 'string' || cwd === '') throw new StepError('A kit step was called without the project directory (ctx.cwd).')
  return cwd
}

/** Cross-run models cache, keyed to the CLI rather than to any one repo. */
export function modelsCacheDir() {
  return path.join(os.homedir(), '.config', 'software-factory-kit')
}
