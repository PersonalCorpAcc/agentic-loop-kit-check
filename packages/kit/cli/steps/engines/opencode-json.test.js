import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

vi.mock('../../lib/exec.js', () => ({
  success: vi.fn(),
}))

import { patchOpencodeJson, patchOpencodePackage } from './opencode-json.js'

let tmpDir

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode-json-test-'))
})

afterEach(() => {
  vi.restoreAllMocks()
  fs.rmSync(tmpDir, { recursive: true, force: true })
})

function readConfig() {
  return JSON.parse(fs.readFileSync(path.join(tmpDir, 'opencode.jsonc'), 'utf-8'))
}

describe('patchOpencodeJson()', () => {
  // Repos onboarded by 2.0.x carry `disable: true` on both agents. Leaving it
  // would hide build and plan entirely, since disable wins over mode.
  it('clears the disable flag left by earlier versions', async () => {
    fs.writeFileSync(
      path.join(tmpDir, 'opencode.jsonc'),
      JSON.stringify({
        $schema: 'https://opencode.ai/config.json',
        default_agent: 'fullstack-engineer',
        agent: { build: { disable: true }, plan: { disable: true } },
      }, null, 2),
    )

    const result = await patchOpencodeJson(tmpDir)
    expect(result.patched).toBe(true)

    const config = readConfig()
    expect(config.agent.build.disable).toBeUndefined()
    expect(config.agent.plan.disable).toBeUndefined()
    expect(config.agent.build.mode).toBe('primary')
    expect(config.agent.plan.mode).toBe('primary')
    expect(config.agent.plan.permission.edit).toBe('deny')
  })

  // fullstack-engineer became a subagent when build and plan took over as the
  // only primaries, so a default_agent pointing at it leaves opencode with no
  // valid agent to open a session with.
  it('repoints a default_agent left on fullstack-engineer', async () => {
    fs.writeFileSync(
      path.join(tmpDir, 'opencode.jsonc'),
      JSON.stringify({ default_agent: 'fullstack-engineer' }, null, 2),
    )

    await patchOpencodeJson(tmpDir)

    expect(readConfig().default_agent).toBe('plan')
  })

  it('defaults a config that never had one to plan', async () => {
    await patchOpencodeJson(tmpDir)

    expect(readConfig().default_agent).toBe('plan')
  })

  it('leaves a deliberate choice of build alone', async () => {
    fs.writeFileSync(
      path.join(tmpDir, 'opencode.jsonc'),
      JSON.stringify({ default_agent: 'build' }, null, 2),
    )

    await patchOpencodeJson(tmpDir)

    expect(readConfig().default_agent).toBe('build')
  })

  it('creates the file with agent block when missing', async () => {
    await patchOpencodeJson(tmpDir)

    const config = readConfig()
    expect(config.agent.build.mode).toBe('primary')
    expect(config.agent.plan.mode).toBe('primary')
    expect(config.agent.plan.permission.edit).toBe('deny')
    expect(config.agent.build.disable).toBeUndefined()
    expect(config.agent.plan.disable).toBeUndefined()
    expect(config.$schema).toBe('https://opencode.ai/config.json')
    expect(config.permission.question).toBe('allow')
    expect(config.permission.todowrite).toBe('allow')
    expect(config.permission.skill).toBe('allow')
    expect(config.skills.paths).toEqual(['.agents/skills'])
  })

  it('adds agent block to existing config without touching other keys', async () => {
    fs.writeFileSync(
      path.join(tmpDir, 'opencode.jsonc'),
      JSON.stringify({
        $schema: 'https://opencode.ai/config.json',
        model: 'anthropic/claude-sonnet-4-5',
        plugin: ['some-plugin'],
      }, null, 2),
    )

    await patchOpencodeJson(tmpDir)

    const config = readConfig()
    expect(config.agent.build.mode).toBe('primary')
    expect(config.agent.plan.mode).toBe('primary')
    expect(config.agent.plan.permission.edit).toBe('deny')
    expect(config.agent.build.disable).toBeUndefined()
    expect(config.agent.plan.disable).toBeUndefined()
    expect(config.model).toBe('anthropic/claude-sonnet-4-5')
    expect(config.plugin).toEqual(['some-plugin'])
    expect(config.skills.paths).toEqual(['.agents/skills'])
  })

  it('does not write when build/plan are already overridden and skill loading is allowed', async () => {
    fs.writeFileSync(
      path.join(tmpDir, 'opencode.jsonc'),
      JSON.stringify({
        $schema: 'https://opencode.ai/config.json',
        default_agent: 'plan',
        agent: {
          build: { mode: 'primary' },
          plan: { mode: 'primary', permission: { edit: 'deny' } },
        },
        permission: {
          question: 'allow',
          todowrite: 'allow',
          skill: 'allow',
        },
        skills: { paths: ['.agents/skills'] },
        compaction: { auto: true, prune: true },
        instructions: ['AGENTS.md', '.agents/KIT.md'],
      }, null, 2),
    )

    const result = await patchOpencodeJson(tmpDir)
    expect(result.patched).toBe(false)
  })

  it('allows all skills when only skill permission is missing', async () => {
    fs.writeFileSync(
      path.join(tmpDir, 'opencode.jsonc'),
      JSON.stringify({
        $schema: 'https://opencode.ai/config.json',
        agent: {
          build: { mode: 'primary' },
          plan: { mode: 'primary', permission: { edit: 'deny' } },
        },
        permission: { skill: { 'internal-*': 'deny' } },
      }, null, 2),
    )

    const result = await patchOpencodeJson(tmpDir)
    expect(result.patched).toBe(true)

    const config = readConfig()
    expect(config.permission.skill).toBe('allow')
  })

  it('creates skill permissions when the file is missing', async () => {
    await patchOpencodeJson(tmpDir)

    const config = readConfig()
    expect(config.permission.skill).toBe('allow')
    expect(config.permission.question).toBe('allow')
    expect(config.permission.todowrite).toBe('allow')
    expect(config.skills.paths).toEqual(['.agents/skills'])
  })

  it('preserves comments in JSONC files', async () => {
    const jsonc = `{
  // This is a comment
  "$schema": "https://opencode.ai/config.json",
  "model": "anthropic/claude-sonnet-4-5"
}
`
    fs.writeFileSync(path.join(tmpDir, 'opencode.jsonc'), jsonc)

    await patchOpencodeJson(tmpDir)

    const content = fs.readFileSync(path.join(tmpDir, 'opencode.jsonc'), 'utf-8')
    expect(content).toContain('This is a comment')
    expect(content).toContain('"mode": "primary"')
  })

  it('returns patched:false on parse error', async () => {
    fs.writeFileSync(path.join(tmpDir, 'opencode.jsonc'), '{ invalid json }')

    const result = await patchOpencodeJson(tmpDir)
    expect(result.patched).toBe(false)
    expect(result.reason).toBe('parse error')
  })

  it('adds .agents/skills to skills.paths when missing', async () => {
    fs.writeFileSync(
      path.join(tmpDir, 'opencode.jsonc'),
      JSON.stringify({
        $schema: 'https://opencode.ai/config.json',
        agent: {
          build: { mode: 'primary' },
          plan: { mode: 'primary', permission: { edit: 'deny' } },
        },
        permission: {
          question: 'allow',
          todowrite: 'allow',
          skill: 'allow',
        },
      }, null, 2),
    )

    const result = await patchOpencodeJson(tmpDir)
    expect(result.patched).toBe(true)

    const config = readConfig()
    expect(config.skills.paths).toEqual(['.agents/skills'])
  })

  it('appends .agents/skills to existing skills.paths without removing other paths', async () => {
    fs.writeFileSync(
      path.join(tmpDir, 'opencode.jsonc'),
      JSON.stringify({
        $schema: 'https://opencode.ai/config.json',
        agent: {
          build: { mode: 'primary' },
          plan: { mode: 'primary', permission: { edit: 'deny' } },
        },
        permission: {
          question: 'allow',
          todowrite: 'allow',
          skill: 'allow',
        },
        skills: { paths: ['/custom/skills'] },
      }, null, 2),
    )

    const result = await patchOpencodeJson(tmpDir)
    expect(result.patched).toBe(true)

    const config = readConfig()
    expect(config.skills.paths).toEqual(['/custom/skills', '.agents/skills'])
  })

  it('strips the stale opencode-browser plugin and adds no browser server', async () => {
    fs.writeFileSync(
      path.join(tmpDir, 'opencode.jsonc'),
      JSON.stringify({
        $schema: 'https://opencode.ai/config.json',
        plugin: [
          '@different-ai/opencode-browser@4.6.1',
          '@mohak34/opencode-notifier@0.2.8',
        ],
      }, null, 2),
    )

    const result = await patchOpencodeJson(tmpDir)
    expect(result.patched).toBe(true)

    const config = readConfig()
    expect(config.plugin).toEqual(['@mohak34/opencode-notifier@0.2.8'])
    expect(config.mcp).toBeUndefined()
  })

  it('leaves a project\'s own mcp servers alone, a browser server included', async () => {
    const mcp = {
      playwright: { type: 'local', command: ['npx', '@playwright/mcp'] },
      'agent-browser': { type: 'local', command: ['agent-browser', 'mcp', '--tools', 'core'], enabled: true },
    }
    fs.writeFileSync(path.join(tmpDir, 'opencode.jsonc'), JSON.stringify({ $schema: 'https://opencode.ai/config.json', mcp }, null, 2))

    await patchOpencodeJson(tmpDir)

    expect(readConfig().mcp).toEqual(mcp)
  })

  // Feature 009 FR-038: the kit's guidance is a file the kit owns, loaded beside the repository's
  // AGENTS.md, never written into it.
  it('adds the kit\'s guidance to the instructions once, keeping the project\'s own', async () => {
    fs.writeFileSync(path.join(tmpDir, 'opencode.jsonc'), JSON.stringify({ instructions: ['AGENTS.md', 'docs/rules.md'] }, null, 2))

    expect((await patchOpencodeJson(tmpDir)).patched).toBe(true)
    expect(readConfig().instructions).toEqual(['AGENTS.md', 'docs/rules.md', '.agents/KIT.md'])
    expect((await patchOpencodeJson(tmpDir)).patched).toBe(false)
    expect(readConfig().instructions).toEqual(['AGENTS.md', 'docs/rules.md', '.agents/KIT.md'])
  })
})

describe('patchOpencodePackage()', () => {
  it('updates only the shipped OpenCode plugin dependencies', async () => {
    const packagePath = path.join(tmpDir, '.opencode', 'package.json')
    fs.mkdirSync(path.dirname(packagePath), { recursive: true })
    fs.writeFileSync(packagePath, JSON.stringify({
      dependencies: {
        '@opencode-ai/plugin': '1.17.13',
        '@opentui/core': '0.3.4',
        '@opentui/solid': '0.3.4',
        'solid-js': '1.9.10',
        custom: '1.0.0',
      },
    }))

    await patchOpencodePackage(tmpDir)

    const packageJson = JSON.parse(fs.readFileSync(packagePath, 'utf-8'))
    expect(packageJson.dependencies).toEqual({
      '@opencode-ai/plugin': '1.18.19',
      '@opentui/core': '0.5.6',
      '@opentui/solid': '0.5.6',
      'solid-js': '1.9.12',
      custom: '1.0.0',
    })
  })

  it('removes the retired opencode-browser dependency', async () => {
    const packagePath = path.join(tmpDir, '.opencode', 'package.json')
    fs.mkdirSync(path.dirname(packagePath), { recursive: true })
    fs.writeFileSync(packagePath, JSON.stringify({
      dependencies: {
        '@opencode-ai/plugin': '1.18.19',
        '@different-ai/opencode-browser': '4.6.1',
        '@mohak34/opencode-notifier': '0.2.8',
      },
    }))

    await patchOpencodePackage(tmpDir)

    const packageJson = JSON.parse(fs.readFileSync(packagePath, 'utf-8'))
    expect(packageJson.dependencies['@different-ai/opencode-browser']).toBeUndefined()
    expect(packageJson.dependencies['@opencode-ai/plugin']).toBe('1.18.19')
    expect(packageJson.dependencies['@mohak34/opencode-notifier']).toBe('0.2.8')
  })
})

describe('opencode.jsonc stays strict JSON (feature 004, FR-022, FR-023)', () => {
  const HARNESS_CONFIG = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../../../payload/opencode.jsonc')

  it('ships a comment-free root configuration', () => {
    const text = fs.readFileSync(HARNESS_CONFIG, 'utf-8')
    expect(() => JSON.parse(text)).not.toThrow()
    expect(text).not.toMatch(/^\s*\/\//m)
  })

  it.each([
    ['no file', null],
    ['the shipped file', () => fs.readFileSync(HARNESS_CONFIG, 'utf-8')],
    ['a stale disable flag', () => JSON.stringify({ $schema: 'x', default_agent: 'fullstack-engineer', agent: { build: { disable: true }, plan: { disable: true } } }, null, 2)],
    ['a stale browser plugin', () => JSON.stringify({ $schema: 'x', plugin: ['@different-ai/opencode-browser@1.0.0'] }, null, 2)],
  ])('parses strictly after patching %s', async (_label, seed) => {
    if (seed) fs.writeFileSync(path.join(tmpDir, 'opencode.jsonc'), seed())
    await patchOpencodeJson(tmpDir)
    expect(() => readConfig()).not.toThrow()
  })
})
