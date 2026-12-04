<div align="center">

<img src="assets/logo.png" alt="Software Factory kit" width="160" />

# 🧰 Software Factory kit

**Installs the Software Factory's process into a repository, and keeps it up to date: the skills the agentic loop calls, their commands and engine adapters, and the [OpenCode](https://opencode.ai) wiring for [OpenSpec](https://github.com/fission-ai/openspec), [codegraph](https://github.com/colbymchenry/codegraph) and [agentmemory](https://github.com/rohitg00/agentmemory).**

Package: `<scope>/kit`. `<scope>` is the product organisation's package scope, which the delivery pipeline's configuration sets at release; a development checkout's manifest says `@software-factory-dev/kit`.

</div>

## What it is

The kit is the part of Software Factory, the Plain Concepts toolkit, that goes into a repository. The factory builds products of any kind, so the kit carries **process only**: how a change is explored, proposed, implemented, verified and archived. What a product is, how it is built and what an agent must never do in it are that repository's own knowledge, in its own `AGENTS.md` and the documents that routes to. The kit never writes, patches or deletes a repository's `AGENTS.md`, `CLAUDE.md`, `ARCHITECTURE.md`, `DESIGN.md` or any other instruction file.

What it ships:

| Part | What it is |
| --- | --- |
| The loop's eight capabilities | `plan-run`, `plan-explore`, `plan-propose`, `plan-implement`, `plan-archive`, `plan-story`, `repo-verify`, `repo-audit`: skills in `.agents/skills/` with a command of the same name in `.opencode/commands/` (`capabilities.json` is the list) |
| `plan-verification` | Writes the journey the loop's evidence capture replays in a headless browser, taking how the app starts from the repository's own documents |
| `guardrails-generic` | The operating rules every engineer worker follows: secrets, scratch files under `.opencode/.tmp/`, safe git, the engineer workflow, and the tool guidance the optimisation step adds |
| `diff-budget.mjs` | In `.agents/scripts/`: a comment and test budget for a diff, with the language rules in one table. The loop's merge gate runs it as `gate.codeRules.command` (`node .opencode/scripts/diff-budget.mjs`), with the pull request's base in the environment variable `BASE` |
| `.agents/KIT.md` | The kit's own guidance (how each engine reaches the skills, the capability contract, install order), loaded through `opencode.jsonc`'s `instructions` beside the repository's `AGENTS.md` |
| Plugins, hooks and adapters | OpenCode plugins (tiered subagents, the subagent monitor, system reminders); the refusals of destructive git and scratch files outside the repository, one list in `.agents/hooks/` enforced under OpenCode and, through a pre-tool hook in `.claude/settings.json`, under Claude Code; engine adapters in `.opencode/commands/` and `.claude/` |

**The onboarding set** is optional and installed only when asked for: `repo-initialise`, `make-architecture`, `make-design` and `make-guardrails`. A repository that joins the factory with few or no documents can have them drafted: on a branch of their own, ending in a pull request a person reviews. `AGENTS.md` is drafted as a short map (about 150 lines at most) into the other documents; an existing document is amended in the pull request, never replaced or deleted. The loop never calls them.

## Commands

| Command | What it does |
| --- | --- |
| `npx <scope>/kit` | Installs the kit. A wizard runs once and saves the answers to `.agents/kit.json`. |
| `software-factory kit` | The same, from the factory's one command when the loop (`<scope>/loop`) is installed (feature 011). |
| `npx <scope>/kit update` | Reinstalls from those saved answers, asking nothing. Keeps files a project edited. |
| `npx <scope>/kit update --check` | Says what `update` would refresh and what it would keep, writes nothing, and exits 1 if anything differs. Add `--json` for CI. |
| `npx <scope>/kit onboard` | Adds the onboarding set; then run `/repo-initialise` in OpenCode. |
| `npx <scope>/kit join` | Sets up a teammate's machine. Touches no committed file. |

Single steps run on their own and reuse `.agents/kit.json`: `platform`, `copy`, `openspec`, `models`, `optimization`, `metadata`, `strict-config`. `npx <scope>/kit --help` lists them.

Requires **Node.js 20.19 or higher**.

### Keeping the kit current

```bash
npx <scope>/kit@latest update
```

`update` keeps a hash of every file it manages in `.agents/kit-managed.json`, compared with the content between the kit's markers removed and line endings normalised, so a patched file or a Windows checkout is not mistaken for an edit. It refreshes what nobody changed and reports what it kept. A skill or command the kit no longer ships is removed when unedited and reported when not. Skills it patches after copying (`plan-archive`, `guardrails-generic`) are refreshed and patched again when unchanged.

## The wizard

| Step | What happens |
| --- | --- |
| **Source scope** | The current repository, or sibling source roots for analysis |
| **Platform** | Backlog (GitHub, Azure DevOps, Jira, browser-based or none) and repository (GitHub, Azure DevOps, GitLab or none), mixed if needed; it decides the archive step's pull request commands |
| **Copy** | The skills, commands, plugins, `KIT.md`, engine adapters and `skills-lock.json` |
| **OpenSpec** | `openspec init`, for change management |
| **Models** | Plan, build and fast models from [models.dev](https://models.dev), with cost indicators |
| **Optimisation** | Optional: RTK, opencode-quota, Simple English, codegraph, agentmemory, humanizer, and their guidance in `guardrails-generic` |
| **Metadata** | Writes `.agents/kit.json` |

## Agents

```
build                  primary. Implements. Full write access.
plan                   primary. Same body as build, but cannot edit files.
fullstack-engineer     subagent. The body build and plan share, and the fallback worker.
*-engineer.<tier>      subagent. A worker pinned to a plan/build/fast model.
```

`build` and `plan` override OpenCode's own two primaries; the `subagent-tiers` plugin regenerates both from `fullstack-engineer.md` on every start. `plan-implement` spawns workers in parallel waves, capped at `agents.maxConcurrent`, and each follows `guardrails-generic` and the repository's own guardrails when it has them.

## Engines

Skills and commands are canonical in `.agents/skills/` and `.agents/commands/`, which no engine owns (feature 011). OpenCode reads the skills through `opencode.jsonc` and the generated command adapters in `.opencode/commands/`, with the plugins. Claude Code reads the generated adapters in `.claude/skills/<name>/SKILL.md` (and `.claude/commands/` for a command with no skill of its name), which name their canonical file. Tiered subagents and the subagent monitor are OpenCode plugins with no Claude Code equivalent. Other engines read `.agents/skills/<name>/SKILL.md` directly. An existing `.claude` file the kit did not write is kept and reported.

| Engine | Reads | Does not read |
|---|---|---|
| OpenCode | `.agents/skills/` (through `opencode.jsonc`), `.opencode/commands/`, `.opencode/plugins/`, `.opencode/agents/` | `.claude/` |
| Claude Code | `.claude/skills/`, `.claude/commands/`, `.claude/settings.json` (the pre-tool hook) | `.agents/` directly; its adapters name the canonical file there |

Checked live on 04/12/2026 (feature 011 T010, research R3): with the kit installed for both engines,
OpenCode 2.0.26 listed each of the kit's skills once, beside its own `opencode` and `report`, and
none twice, so its Claude-compatible discovery needs no switch in `opencode.jsonc`. Claude Code's
half was checked on 01/12/2026 (T043).

## Token budget controls

Long unattended sessions consume tokens. Set provider-side soft and hard limits first; route cheap models to orchestration and capable ones to implementation; install the quota plugin (`@slkiser/opencode-quota`) and check `/quota` between waves.

## Prerequisites

| Requirement | Notes |
| --- | --- |
| **Node.js 20.19 or higher** | Required |
| **[OpenCode](https://opencode.ai)** | The agent runtime |
| **[gh](https://cli.github.com)**, **[az](https://learn.microsoft.com/en-us/cli/azure/install-azure-cli)** with azure-devops, **[acli](https://developer.atlassian.com/cloud/acli/guides/install-acli/)** or **[glab](https://gitlab.com/gitlab-org/cli/#installation)** | For the platform chosen, authenticated |

## Development

`payload/` is what lands in a repository; `cli/` is the installer; `contributing/` holds guidance for people and agents changing this package (not published).

```
payload/   what a repository receives, copied verbatim and patched where marked
cli/       commands (wizard, update, join, single steps), steps, presets, fragments, utils
skills/    skills about this CLI
assets/    the logo
```

`cli/presets/` shapes the wizard (source, platforms, models, optimisation, quota). `cli/fragments/` holds the Markdown injected between `<!-- KIT-*-START -->` and `-END -->` markers: the archive step's platform commands and the guardrails' tool guidance. Every filename the kit writes into a project, the onboarding set and the retired paths are declared once in `cli/lib/paths.js`.

```bash
pnpm install
node cli/index.js   # run the CLI locally
pnpm test
pnpm lint
```

Tests use [Vitest](https://vitest.dev); linting is ESLint flat config.

---

## License

MIT © [Plain Concepts](https://github.com/PlainConceptsPlatform)
