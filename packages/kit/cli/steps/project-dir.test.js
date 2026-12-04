// Feature 007 T214 (T188 residue, 06 M4): a step takes the project it works in as `ctx.cwd` and
// never reads the working directory, so a step run against a temporary project touches only it.
// The commands read the working directory once, at their entry, and pass it down.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

vi.mock('execa', () => ({ execa: vi.fn().mockResolvedValue({ exitCode: 0, stdout: '', stderr: '' }) }))
vi.mock('../lib/exec.js')
vi.mock('../lib/process.js', () => ({ exit: vi.fn() }))

import { execa } from 'execa'
import { StepError } from '../lib/errors.js'
import { copyContentStep } from './copy/index.js'
import { writeKitConfig } from './metadata/index.js'
import { initOpenspec } from './openspec/index.js'
import { tokenOptimizationStep } from './tools/index.js'
import { patchGuardrails } from './tools/patch-guardrails.js'
import { writeModelsToConfigs } from './models/write.js'
import { runStrictConfig } from './config/strict.js'
import { chooseSourceScope } from './source/index.js'
import { chooseModels } from './models/index.js'
import { runInstall } from '../commands/install.js'
import { runUpdate } from '../commands/update.js'

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function sourceFiles(dir) {
  const files = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) files.push(...sourceFiles(full))
    else if (entry.name.endsWith('.js') && !entry.name.endsWith('.test.js')) files.push(full)
  }
  return files
}

function tree(dir) {
  return fs.readdirSync(dir, { recursive: true }).map(String).sort()
}

describe('where the working directory is read', () => {
  it('is nowhere in a step or a library, only at a command\'s entry', () => {
    const reads = []
    for (const file of sourceFiles(CLI)) {
      const relative = path.relative(CLI, file).split(path.sep).join('/')
      fs.readFileSync(file, 'utf-8').split('\n').forEach((line, index) => {
        if (/process\.cwd\(\)/.test(line) && !/^\s*(\*|\/\/)/.test(line)) reads.push(`${relative}:${index + 1}`)
      })
    }
    expect(reads.every(read => read.startsWith('commands/')), reads.join('\n')).toBe(true)
    // One read per command, as the default of its entry point's options.
    const commands = reads.map(read => read.split(':')[0]).sort()
    expect(commands).toEqual(['commands/install.js', 'commands/join.js', 'commands/single.js', 'commands/update.js', 'commands/wizard.js'])
  })

  it('refuses a step called without a project, by a typed error', async () => {
    await expect(copyContentStep('github', {})).rejects.toBeInstanceOf(StepError)
    await expect(writeKitConfig({})).rejects.toBeInstanceOf(StepError)
    await expect(tokenOptimizationStep({ skipPrompt: true })).rejects.toBeInstanceOf(StepError)
    await expect(initOpenspec()).rejects.toBeInstanceOf(StepError)
    await expect(chooseSourceScope()).rejects.toBeInstanceOf(StepError)
    await expect(chooseModels()).rejects.toBeInstanceOf(StepError)
  })
})

describe('a step run against a temporary project', () => {
  let project, decoy
  beforeEach(() => {
    vi.clearAllMocks()
    project = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-project-'))
    decoy = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-decoy-'))
    // Anything that still read the working directory would write here.
    vi.spyOn(process, 'cwd').mockReturnValue(decoy)
  })
  afterEach(() => {
    vi.restoreAllMocks()
    fs.rmSync(project, { recursive: true, force: true })
    fs.rmSync(decoy, { recursive: true, force: true })
  })

  // Every command a step started ran in the project, or is a global install that has no project.
  function commandsRanInTheProject() {
    for (const [command, args, options] of vi.mocked(execa).mock.calls) {
      const global = args.includes('--global') || args.includes('-g') || args[0] === '--version'
      if (!global) expect(options?.cwd, `${command} ${args.join(' ')}`).toBe(project)
    }
  }

  it('writes every step\'s files into the project and nothing into the working directory', async () => {
    const ctx = { cwd: project, engines: ['opencode', 'claude'], forceOverwrite: true, sourceMode: 'current', sourceRoots: [] }
    await copyContentStep({ backlogPlatform: 'github', repoPlatform: 'github' }, ctx)
    await initOpenspec({ cwd: project })
    await writeModelsToConfigs({ buildModel: 'provider/model', cwd: project })
    const tools = await tokenOptimizationStep({ skipPrompt: true, ctx })
    await patchGuardrails({ rtk: true }, { cwd: project })
    await writeKitConfig({ ...ctx, backlogPlatform: 'github', repoPlatform: 'github', optionalTools: tools })
    expect(await runStrictConfig({ cwd: project })).toBe(0)

    expect(tree(decoy)).toEqual([])
    const written = tree(project).map(entry => entry.split(path.sep).join('/'))
    expect(written).toEqual(expect.arrayContaining([
      '.agents/kit.json',
      '.agents/kit-managed.json',
      '.agents/skills/guardrails-generic/SKILL.md',
      '.claude/skills/plan-run/SKILL.md',
      '.opencode/opencode-quota/quota-toast.json',
      'opencode.jsonc',
      'skills-lock.json',
    ]))
    expect(JSON.parse(fs.readFileSync(path.join(project, 'opencode.jsonc'), 'utf-8')).model).toBe('provider/model')
    commandsRanInTheProject()
  })

  it('installs and updates through the commands given a project, leaving the working directory alone', async () => {
    await runInstall(['--yes', '--engine', 'claude'], { cwd: project })
    await runUpdate({ cwd: project })
    await runUpdate({ check: true, cwd: project })

    expect(tree(decoy)).toEqual([])
    expect(JSON.parse(fs.readFileSync(path.join(project, '.agents', 'kit.json'), 'utf-8')).engines).toEqual(['claude'])
    expect(fs.existsSync(path.join(project, '.opencode', 'commands'))).toBe(false)
    commandsRanInTheProject()
  })
})
