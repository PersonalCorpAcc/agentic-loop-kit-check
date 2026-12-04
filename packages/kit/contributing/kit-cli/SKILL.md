---
name: kit-cli
description: Drive the Software Factory kit CLI - install the kit into a repository, bring an existing one up to date, set up a teammate's machine, or rerun a single step. Load when asked to install, update, or repair the Software Factory kit, when a repo needs AI/agent scaffolding set up, or when a command like `npx <scope>/kit` fails and needs diagnosing.
license: MIT
---

# Software Factory kit CLI

The kit CLI installs the **Software Factory kit**, part of Plain Concepts' Software Factory toolkit, into a repository and keeps it up to date. The kit is the set of files agents work from: slash commands, skills, an agent team, OpenCode plugins, an OpenSpec workspace, and generated `ARCHITECTURE.md` and `DESIGN.md`.

`<scope>` is the product organisation's package scope, which the delivery pipeline's configuration sets at release; a development checkout's manifest says `@software-factory-dev/kit`.

Everything runs against the **current working directory**. `cd` into the target repository first; there is no `--path` flag.

## Pick the right verb

Read the repo before running anything. `.agents/kit.json` is the marker for "kit already installed".

| Situation | Command |
| --- | --- |
| No `.agents/kit.json` | `npx <scope>/kit@latest` (the install wizard) |
| No `.agents/kit.json`, no person at the keyboard | `npx <scope>/kit@latest install --yes --engine <opencode\|claude>` |
| Kit present, want the latest release's files | `npx <scope>/kit@latest update` |
| Kit present, new machine or new teammate | `npx <scope>/kit join` |
| One specific thing needs redoing | a single step command, see below |

Requires Node.js 20.19 or later.

## The install wizard is interactive

The wizard asks about source scope, backlog and repository platform, three models, and optional token-optimization tools. **Do not run it in a non-interactive shell.** It will hang or abort. If you cannot present prompts to a human, say so and hand the command to the user rather than trying to drive it.

Everything else (`install --yes`, `update`, `join`, `onboard`, and the single-step commands other than `platform`, `models`, `optimization`) runs without prompts. `install --yes` with no `--engine` writes the canonical files only; name each engine whose adapters you want.

## Single-step commands

Run one step without the full wizard. Each reuses context from `.agents/kit.json` when it needs to.

```
platform        Choose backlog + repository platform
copy            Copy skills, commands, hooks and plugins into the repo
openspec        Initialise the OpenSpec workspace
models          Choose plan / build / fast models
optimization    Configure the token-saving tools (RTK, quota, Simple English, codegraph, agentmemory, humanizer)
metadata        Rewrite .agents/kit.json
strict-config   Make opencode.jsonc strict JSON; --check only reports
```

`metadata` last if you ran several, because it refreshes the config the others read.

## What lands in the repo

```
.agents/
  kit.json                kit config: platform, models, engines, agents.maxConcurrent
  kit-managed.json        hash per managed file, so update spares your edits
  KIT.md                  the kit's own guidance
  skills/ commands/       the process skills and their commands (canonical, every engine)
  hooks/                  the refusal list every engine enforces
  scripts/                diff-budget.mjs
.opencode/, opencode.jsonc  only with --engine opencode: command adapters, plugins, kit.user.json and
                          kit-run.json (both gitignored)
.claude/                 only with --engine claude: skill and command adapters, the pre-tool hook
```

The kit ships process only. The repository's own documents (`AGENTS.md`, `CLAUDE.md`, `ARCHITECTURE.md`, `DESIGN.md`) are the repository's, and the kit never writes them. `onboard` adds the onboarding set, whose `/repo-initialise` drafts them on a branch for a person to review.

## `update` is edit-safe

`update` compares each managed file against the hash recorded in `.agents/kit-managed.json`. Files you changed by hand are left alone and reported as preserved. `openspec/config.yaml` and `opencode.jsonc` are never overwritten. A skill the kit no longer ships is removed only when the manifest shows it unedited. So `update` is safe to run repeatedly, and a second consecutive run should report no changes.

## Diagnosing failures

**"No kit config found. Run the wizard first."** `update` or a step needs `.agents/kit.json` and it is absent. Run the wizard.

**A platform step reports nothing and changes nothing.** Platform content is injected into `<!-- KIT-PLATFORM-*-START/END -->` marker pairs. If a marker pair is missing from the target file, injection is skipped silently. Check the markers exist before concluding the step worked.

**Skills missing after install.** Skill installation ends with `npx skills experimental_install --yes`, run once at the end of the optimization step. If it failed, rerun it directly in the repo.

**Platform CLI warnings.** The kit expects `gh` (GitHub), `az` + azure-devops extension (Azure DevOps), `acli` (Jira), `glab` (GitLab), each authenticated. These are warnings, not fatal; the kit installs, but the matching `/ops-*` flows will not work until the CLI is present.

## Rules

- Never edit `.agents/kit.json` by hand to change models. Use `/make-user-model <tier> <model>` inside OpenCode, or the `models` step.
- Never commit `kit.user.json` or `kit-run.json`. Both belong in `.opencode/.gitignore`, which `join` verifies.
- `update --check` writes nothing and exits 1 when anything differs; use it before `update` on a repository you do not own.
