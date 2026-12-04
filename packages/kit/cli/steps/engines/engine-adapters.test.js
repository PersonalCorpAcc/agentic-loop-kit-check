// Feature 007 KIT-05 (FR-055): the kit's skills are canonical in .agents/skills and, since
// feature 011, its commands in .agents/commands; every supported engine gets a thin adapter
// where it looks, which resolves to the same canonical file. On 22/11/2026 a loop run under Claude Code
// called its Skill tool for plan-run and got "Unknown skill", because Claude Code
// looks in .claude/skills. These tests install the shipped tree into a scratch
// directory, generate the adapters, and resolve each one back to its canonical file.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

vi.mock('../../lib/exec.js')

import { ADAPTER_MARKER, ENGINES, adapterTarget, readFrontmatter, writeEngineAdapters } from './engine-adapters.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const HARNESS = path.resolve(__dirname, '../../../payload')
const CONTRACT = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../../contracts/capabilities.json'), 'utf-8')).capabilities
const OPENSPEC_SKILL = 'openspec-explore'

let cwd

function installShippedTree(dir) {
  for (const skill of fs.readdirSync(path.join(HARNESS, '.agents', 'skills'))) {
    fs.cpSync(path.join(HARNESS, '.agents', 'skills', skill), path.join(dir, '.agents', 'skills', skill), { recursive: true })
  }
  fs.cpSync(path.join(HARNESS, '.agents', 'commands'), path.join(dir, '.agents', 'commands'), { recursive: true })
  fs.mkdirSync(path.join(dir, '.agents', 'skills', OPENSPEC_SKILL), { recursive: true })
  fs.writeFileSync(path.join(dir, '.agents', 'skills', OPENSPEC_SKILL, 'SKILL.md'),
    '---\nname: openspec-explore\ndescription: "Enter explore mode: think through ideas."\n---\n\nExplore.\n')
}

const installedSkills = () => fs.readdirSync(path.join(cwd, '.agents', 'skills')).sort()
const read = relative => fs.readFileSync(path.join(cwd, relative), 'utf-8')

beforeEach(() => {
  cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-adapters-'))
  installShippedTree(cwd)
})

afterEach(() => {
  fs.rmSync(cwd, { recursive: true, force: true })
})

describe('engine adapters (KIT-05)', () => {
  it('supports Claude Code at the paths it reads', () => {
    expect(ENGINES.claude).toEqual(expect.objectContaining({ skills: '.claude/skills', commands: '.claude/commands' }))
  })

  // Feature 011 FR-001, FR-002: OpenCode's folder is an adapter too, not the source.
  it('gives OpenCode a command adapter for every command, naming the canonical file, and no skill adapters', async () => {
    const { kept } = await writeEngineAdapters(cwd)
    expect(kept).toEqual([])
    expect(ENGINES.opencode).toEqual(expect.objectContaining({ skills: null, commands: '.opencode/commands' }))
    const canonical = fs.readdirSync(path.join(cwd, '.agents', 'commands')).sort()
    expect(fs.readdirSync(path.join(cwd, '.opencode', 'commands')).sort()).toEqual(canonical)
    for (const file of canonical) {
      const adapter = read(`.opencode/commands/${file}`)
      expect(adapterTarget(adapter), file).toBe(`.agents/commands/${file}`)
      expect(adapter, file).not.toMatch(/Load the `[a-z0-9-]+` skill/)
    }
  })

  it('replaces the command copy an earlier kit installed in .opencode/commands, and keeps a project\'s own command', async () => {
    fs.mkdirSync(path.join(cwd, '.opencode', 'commands'), { recursive: true })
    fs.writeFileSync(path.join(cwd, '.opencode', 'commands', 'plan-run.md'), read('.agents/commands/plan-run.md').replace(/\n/g, '\r\n'))
    fs.writeFileSync(path.join(cwd, '.opencode', 'commands', 'repo-verify.md'), '---\ndescription: ours\n---\nOur own.\n')
    const { written, kept } = await writeEngineAdapters(cwd)
    expect(written).toContain('.opencode/commands/plan-run.md')
    expect(adapterTarget(read('.opencode/commands/plan-run.md'))).toBe('.agents/commands/plan-run.md')
    expect(kept).toEqual(['.opencode/commands/repo-verify.md'])
    expect(read('.opencode/commands/repo-verify.md')).toBe('---\ndescription: ours\n---\nOur own.\n')
  })

  it('still owns a Claude Code command adapter an earlier kit pointed at .opencode/commands', () => {
    expect(adapterTarget(`x\n${ADAPTER_MARKER}\nread \`.opencode/commands/plan-run.md\` now`)).toBe('.opencode/commands/plan-run.md')
  })

  it('writes a Claude Code skill adapter for every installed kit and OpenSpec skill, the eight capabilities included', async () => {
    const { written, kept } = await writeEngineAdapters(cwd)
    expect(kept).toEqual([])
    const adapted = fs.readdirSync(path.join(cwd, '.claude', 'skills')).sort()
    expect(adapted).toEqual(installedSkills())
    expect(adapted).toEqual(expect.arrayContaining([...CONTRACT, OPENSPEC_SKILL, 'plan-verification']))
    expect(written).toContain('.claude/skills/plan-run/SKILL.md')
  })

  it('resolves every skill adapter to the same SKILL.md, with its name and description', async () => {
    await writeEngineAdapters(cwd)
    for (const name of installedSkills()) {
      const adapter = read(`.claude/skills/${name}/SKILL.md`)
      const target = adapterTarget(adapter)
      expect(target, name).toBe(`.agents/skills/${name}/SKILL.md`)
      expect(fs.existsSync(path.join(cwd, target)), name).toBe(true)
      const canonical = readFrontmatter(read(target))
      const own = readFrontmatter(adapter)
      expect(own.name, name).toBe(canonical.name)
      expect(own.name, name).toBe(name)
      expect(own.description, name).toBe(canonical.description)
      expect(adapter, name).toMatch(/^---\nname: [a-z0-9-]+\ndescription: ".*"\n---\n/)
      expect(adapter, name).toContain('$ARGUMENTS')
      expect(adapter.length, `${name} adapter is thin`).toBeLessThan(1200)
    }
  })

  it('writes no command adapter, because every kit command has a skill of its name', async () => {
    await writeEngineAdapters(cwd)
    const skills = new Set(installedSkills())
    const commandOnly = fs.readdirSync(path.join(cwd, '.agents', 'commands')).map(f => f.slice(0, -3)).filter(n => !skills.has(n))
    expect(commandOnly).toEqual([])
    expect(fs.existsSync(path.join(cwd, '.claude', 'commands'))).toBe(false)
  })

  it('every kit command that loads a skill reaches the same SKILL.md through the skill adapter', async () => {
    await writeEngineAdapters(cwd)
    for (const file of fs.readdirSync(path.join(cwd, '.agents', 'commands'))) {
      const loaded = read(`.agents/commands/${file}`).match(/Load the `([a-z0-9-]+)` skill/)
      if (!loaded) continue
      expect(adapterTarget(read(`.claude/skills/${loaded[1]}/SKILL.md`)), file).toBe(`.agents/skills/${loaded[1]}/SKILL.md`)
    }
  })

  it('is idempotent', async () => {
    await writeEngineAdapters(cwd)
    expect(await writeEngineAdapters(cwd)).toEqual({ written: [], kept: [], removed: [] })
  })

  it('keeps a file the project put where an adapter belongs, and refreshes its own', async () => {
    fs.mkdirSync(path.join(cwd, '.claude', 'skills', 'plan-run'), { recursive: true })
    fs.writeFileSync(path.join(cwd, '.claude', 'skills', 'plan-run', 'SKILL.md'), '---\nname: plan-run\n---\nOurs.\n')
    fs.mkdirSync(path.join(cwd, '.claude', 'skills', 'repo-verify'), { recursive: true })
    fs.writeFileSync(path.join(cwd, '.claude', 'skills', 'repo-verify', 'SKILL.md'), `---\nname: repo-verify\n---\n${ADAPTER_MARKER}\nstale\n`)
    const { written, kept } = await writeEngineAdapters(cwd)
    expect(kept).toEqual(['.claude/skills/plan-run/SKILL.md'])
    expect(read('.claude/skills/plan-run/SKILL.md')).toBe('---\nname: plan-run\n---\nOurs.\n')
    expect(written).toContain('.claude/skills/repo-verify/SKILL.md')
    expect(adapterTarget(read('.claude/skills/repo-verify/SKILL.md'))).toBe('.agents/skills/repo-verify/SKILL.md')
  })

  it('removes its own adapter when the canonical skill is gone, and nothing of the project', async () => {
    await writeEngineAdapters(cwd)
    fs.rmSync(path.join(cwd, '.agents', 'skills', OPENSPEC_SKILL), { recursive: true })
    fs.mkdirSync(path.join(cwd, '.claude', 'skills', 'project-own'), { recursive: true })
    fs.writeFileSync(path.join(cwd, '.claude', 'skills', 'project-own', 'SKILL.md'), '---\nname: project-own\n---\n')
    const { removed } = await writeEngineAdapters(cwd)
    expect(removed).toEqual([`.claude/skills/${OPENSPEC_SKILL}/SKILL.md`])
    expect(fs.existsSync(path.join(cwd, '.claude', 'skills', OPENSPEC_SKILL))).toBe(false)
    expect(fs.existsSync(path.join(cwd, '.claude', 'skills', 'project-own', 'SKILL.md'))).toBe(true)
  })

  it('the kit\'s guidance claims exactly the engines the kit adapts to', () => {
    const guide = fs.readFileSync(path.join(HARNESS, '.agents', 'KIT.md'), 'utf-8')
    expect(guide).not.toMatch(/agent-agnostic|Codex|Gemini/)
    for (const engine of Object.values(ENGINES)) {
      expect(guide).toContain(`**${engine.label}**`)
      if (engine.skills) expect(guide).toContain(`${engine.skills}/<name>/SKILL.md`)
      expect(guide).toContain(`${engine.commands}/<name>.md`)
    }
    expect(guide).toContain('**OpenCode**')
    expect(guide).toMatch(/Any other agent\*\* has no adapter/)
  })

  it('writes nothing for a skill that is not installed', async () => {
    fs.rmSync(path.join(cwd, '.agents', 'skills', 'plan-story'), { recursive: true })
    await writeEngineAdapters(cwd)
    expect(fs.existsSync(path.join(cwd, '.claude', 'skills', 'plan-story'))).toBe(false)
  })
})
