# AGENTS.md

## Which guidance governs which folder

| Folder | What it is | Before changing it, load |
|---|---|---|
| `payload/.agents/skills/`, `payload/.agents/commands/` | the process skills and their commands, installed into every served repository | `contributing/vendored/writing-great-skills/SKILL.md` |
| `payload/` (the rest) | hooks, plugins, scripts and the OpenCode configuration the kit installs | this file's Key patterns |
| `cli/` | the installer and its steps | this file; `contributing/kit-cli/SKILL.md` for what each command does |
| `test/` | tests over the payload's text, and the unattended-run harness | this file's Testing |
| `contributing/` | guidance for working on this package; not shipped | — |

## Project overview

The Software Factory kit is a Node.js CLI tool that installs the factory's process into a repository: the skills the agentic loop calls, their commands and engine adapters, OpenCode plugins and configuration, and `diff-budget.mjs`. It wires OpenCode, OpenSpec, codegraph and agentmemory through an interactive wizard. It ships process only: a repository's knowledge (its `AGENTS.md`, `CLAUDE.md`, `ARCHITECTURE.md`, `DESIGN.md` and other instruction files) is the repository's, and the kit never writes, patches or deletes it (feature 009 FR-038). An optional onboarding set, installed by `onboard`, drafts those documents on a branch for a person to review in a pull request (FR-040).

Key technologies: Node.js 20.19+, ESM (`"type": "module"`), pnpm, Vitest, ESLint flat config. No build step and no bundler. The CLI is plain JavaScript; the only TypeScript is the OpenCode TUI plugin (`payload/.opencode/tui/subagents.tsx`), which OpenCode loads itself.

## Architecture

```
cli/
  index.js                    CLI entry point, dispatches to commands
  commands/                   CLI commands (wizard, single, join, update); `onboard` is a single-step command
  steps/                      Wizard steps (config, copy, engines, metadata, models, openspec, platform, source, tools)
  steps/engines/              Each engine's files: the adapters, Claude Code settings, opencode.json
  steps/tools/                The optional token-saving tools (codegraph, memory, quota, humanizer)
  presets/                    JSON/MD data files that parameterize steps (platforms, models, skills, source, etc.)
  lib/                        Shared modules (copy, exec, markers, models-cache, models-pricing, update-manifest, ...)
payload/                      Files copied into target projects (was harness/ before feature 011)
  .agents/KIT.md              The kit's own guidance, loaded through opencode.jsonc's instructions beside the repository's AGENTS.md
  .agents/skills/             The process skills (the loop's capabilities, plan-verification, guardrails-generic) and the onboarding set
  .agents/commands/           Slash command thin wrappers that load skills (canonical; feature 011)
  .agents/hooks/              The refusal list every engine enforces, and the Claude Code pre-tool hook (feature 011)
  .opencode/plugins/          Server-side plugins (subagent monitor, tiers, system reminders)
  .agents/scripts/            Scripts the process runs under every engine (diff-budget.mjs, the loop's gate.codeRules.command)
  .opencode/tui/              The TUI plugin (TSX, loaded by OpenCode)
  opencode.jsonc              The OpenCode configuration template
contributing/                 Guidance for working on this package, not shipped: kit-cli, and vendored/ development skills
test/payload/                 Tests over the payload's text (skills, commands, plugins); they import no CLI module
test/support/                 What those tests and the harness share (plan-run-static.js)
scripts/write-commands.mjs    Writes payload/.agents/commands/ from the skills' frontmatter (`pnpm generate`)
test/unattended-run/          The K1 git-shim harness for the unattended plan-run check
```

*Corrected 21/11/2026 (feature 007 KIT-07): this section described `src/` and `content/`, which no
longer exist. `cli/agents-md.test.js` now checks that every path above exists.*

The core pattern: `payload/.agents/commands/*.md` are thin wrappers (just "Load the `<name>` skill and follow every step defined in it."). The actual procedure lives in `payload/.agents/skills/<name>/SKILL.md`. This makes commands composable since any agent can load a skill mid-conversation.

The copy step (`cli/steps/copy/index.js`) resolves `CONTENT_DIR` (`payload/`) relative to the source file, copies it to the target project, then patches the kit's own files in place based on platform selection (e.g., injecting the gh/az/glab archive commands into `plan-archive`). The onboarding set's skills and commands (`ONBOARDING_SKILLS` in `cli/lib/paths.js`) are copied only when the project asked for them; `update` removes a skill or command the kit no longer ships (`RETIRED_PATHS`) only when the manifest shows it unedited.

## Setup

The repository is one pnpm workspace with one lockfile at its root (deep review R6); `pnpm install` anywhere in it installs every package.

```bash
pnpm install
```

## Development commands

```bash
pnpm lint          # Run ESLint
pnpm lint:fix      # Auto-fix lint issues
pnpm test          # Run all tests (vitest run)
pnpm test:watch    # Watch mode
```

There is no dev server or build step. The CLI runs directly via `node cli/index.js` or `npx <scope>/kit`.

## Testing

Tests use Vitest with the Node environment. Test files live alongside their source (`*.test.js`) or in `__tests__/` directories.

- Run all tests: `pnpm test`
- Run a single file: `npx vitest run cli/steps/copy/integration.test.js`
- Watch mode: `pnpm test:watch`

Integration tests in `cli/steps/copy/integration.test.js` run patchers against the real template files in `payload/`. They catch drift between `cli/` code and `payload/` templates (heading renames, skill gating, double-escaped preset strings). If you change a template's structure, these tests will fail until you update the patcher or assertions.

Tests mock `execa` and `../../lib/exec.js` to avoid real shell commands, and pass a temporary project to the step as its `cwd`.

## Code style

- ESM only (`import`/`export`, no `require`)
- Double quotes for strings in JS, single quotes inside JSON preset files
- ESLint flat config with strict rules: `prefer-const`, `eqeqeq`, `prefer-template`, `object-shorthand`, `no-unused-vars` (with `^_` ignore pattern for unused args)
- Path resolution: source files use `path.resolve(__dirname, "../../../payload")` to find the content directory relative to the file, not `process.cwd()`. This matters because the package is consumed via `npx`, so the content ships inside `payload/`
- No comments in code unless there is a non-obvious reason worth documenting

## Key patterns

### Path resolution

Source files in `cli/steps/copy/` resolve `CONTENT_DIR` via `path.resolve(__dirname, "../../../payload")` (three levels up from `cli/steps/copy/`). When you move files, update the relative path depth.

### Failures and the project directory

A step fails by throwing `StepError` (`cli/lib/errors.js`), never by exiting: `cli/index.js` prints its message and exits with its `exitCode` (feature 007 T188). A step takes the project it works in as `ctx.cwd` (or a `cwd` argument) and passes it on; it never reads `process.cwd()`, and one called without a project throws (`projectDir` in `cli/lib/paths.js`). Each command reads the working directory once, as the default of its entry point's `cwd` option (feature 007 T214); `cli/steps/project-dir.test.js` holds both rules.

### Template patching

Patchers (`commands.js`, `skills.js`, `opencode-json.js`) read template files from `payload/`, modify them based on platform, and write to the target project; they patch only files the kit owns. The integration tests verify these patchers against real templates. Markers like `<!-- KIT-PLATFORM-ARCHIVE-START -->` / `<!-- KIT-PLATFORM-ARCHIVE-END -->` are used for safe string replacement, always through `replaceBlock`'s replacer function.

### Skill loading

Skills live in `.agents/skills/<name>/SKILL.md` with YAML frontmatter (`name`, `description`, `license`). Commands in `.agents/commands/<name>.md` are thin wrappers that say "Load the `<name>` skill and follow every step defined in it." Never edit a command by hand: each is written from its skill's frontmatter by `pnpm generate` (`scripts/write-commands.mjs`; deep review R9). A skill declares its command under `metadata` (`command: "true"`, and optionally `command-mode`, `command-with`, `command-arguments`); the command's description is the skill's without its "Invoked by" sentence, and `test/payload/command-wrappers.test.js` fails when a committed command differs.

### Engine adapters

Those two paths are canonical and no engine owns them (feature 011). `cli/steps/engines/engine-adapters.js` writes a thin adapter for each supported engine: OpenCode gets `.opencode/commands/<name>.md` for every command (it reads the skills through `opencode.jsonc`); Claude Code gets `.claude/skills/<name>/SKILL.md`, and `.claude/commands/<name>.md` for a command with no skill of its name. A file at an adapter path without the marker is kept, unless it is the copy of the canonical command an earlier kit installed there, which the adapter replaces that carries the canonical name and description and names the canonical file. Never put procedure in an adapter. To support another engine, add it to `ENGINES` and to the engine list in `payload/.agents/KIT.md`; `engine-adapters.test.js` resolves every adapter back to its canonical file (feature 007 KIT-05).

## Project-specific notes

- `contributing/vendored/` holds skills for working on THIS package (caveman, create-agentsmd, humanizer, writing-great-skills); humanizer carries its own licence and an `UPSTREAM.md` naming its source; the other three have no known upstream (JC, 02/12/2026). These are development tools, not part of the CLI content shipped to users. Do not confuse them with `payload/.agents/skills/`, which are the template skills shipped by the CLI.
- `payload/.opencode/node_modules/` and `payload/.opencode/package-lock.json` exist because the content templates include their own package.json for the TUI plugins. These are gitignored and excluded from ESLint.
- The `files` field in `package.json` controls what ships to npm: `cli` (excluding tests and `__tests__`) and `payload` (excluding node_modules).

## PR instructions

- Run `pnpm lint` and `pnpm test` before committing. Both must pass.
- No commit message format requirement, but keep it descriptive.
- The `prepublishOnly` script runs lint and tests before npm publish, so a failing CI will block releases.
