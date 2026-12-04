// Integration tests that run the installer against the REAL payload/ templates. The unit tests mock
// the filesystem and preset layers, which is exactly where the CLI and the templates have drifted
// apart before. These fail the moment either side changes shape without the other.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

vi.mock('execa', () => ({ execa: vi.fn().mockResolvedValue({ exitCode: 0 }) }))
vi.mock('../../lib/exec.js')

import { installSkills } from './skills.js'
import { copyContent } from '../../lib/copy.js'
import { ONBOARDING_SKILLS } from '../../lib/paths.js'
import { resolvePlatform } from '../../commands/single.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const CONTENT_DIR = path.resolve(__dirname, '../../../payload')
const CAPABILITIES = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../../contracts/capabilities.json'), 'utf-8')).capabilities

let tmpDir

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-integration-'))
})

afterEach(() => {
  vi.restoreAllMocks()
  fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

const installed = (...parts) => fs.existsSync(path.join(tmpDir, ...parts))

// Feature 009 FR-037: the kit ships the factory's process, and nothing else.
describe('what the kit ships', () => {
  it('is the loop\'s capabilities, plan-verification, the engineers\' operating rules and the onboarding set', () => {
    const shipped = fs.readdirSync(path.join(CONTENT_DIR, '.agents', 'skills')).sort()
    expect(shipped).toEqual([...CAPABILITIES, 'plan-verification', 'guardrails-generic', ...ONBOARDING_SKILLS].sort())
  })

  it('gives every shipped skill a command of its name, and no command without one', () => {
    const skills = fs.readdirSync(path.join(CONTENT_DIR, '.agents', 'skills')).filter(name => name !== 'guardrails-generic').sort()
    const commands = fs.readdirSync(path.join(CONTENT_DIR, '.agents', 'commands')).map(file => file.replace(/\.md$/, '')).sort()
    expect(commands).toEqual(skills)
  })

  it('ships no instruction file of a repository\'s own', () => {
    for (const name of ['AGENTS.md', 'CLAUDE.md', 'ARCHITECTURE.md', 'DESIGN.md']) {
      expect(fs.existsSync(path.join(CONTENT_DIR, name)), name).toBe(false)
    }
  })
})

// Feature 009 FR-040: the onboarding set is installed only when the project asked for it.
describe('the onboarding set', () => {
  it('is absent from an install that did not ask for it', async () => {
    await copyContent(CONTENT_DIR, tmpDir, 'github', {})
    await installSkills({ cwd: tmpDir })
    for (const name of ONBOARDING_SKILLS) {
      expect(installed('.agents', 'skills', name), name).toBe(false)
      expect(installed('.agents', 'commands', `${name}.md`), name).toBe(false)
    }
    for (const name of CAPABILITIES) expect(installed('.agents', 'skills', name, 'SKILL.md'), name).toBe(true)
  })

  it('is installed, skills and commands, when the project asked for it', async () => {
    await copyContent(CONTENT_DIR, tmpDir, 'github', { onboarding: true })
    await installSkills({ onboarding: true, cwd: tmpDir })
    for (const name of ONBOARDING_SKILLS) {
      expect(installed('.agents', 'skills', name, 'SKILL.md'), name).toBe(true)
      expect(installed('.agents', 'commands', `${name}.md`), name).toBe(true)
    }
  })
})

// Feature 009 FR-038: a repository's knowledge is the repository's.
// Feature 011 FR-006, FR-007: the refusal list and the Claude Code hook ship; their tests stay here.
describe('the refusals every engine enforces', () => {
  it('install beside the plugin that imports them, without their tests', async () => {
    await copyContent(CONTENT_DIR, tmpDir, 'github', {})
    expect(installed('.agents', 'hooks', 'refusals.mjs')).toBe(true)
    expect(installed('.agents', 'hooks', 'claude-pre-tool.mjs')).toBe(true)
    expect(installed('.agents', 'hooks', 'refusals.test.js')).toBe(false)
    expect(fs.readFileSync(path.join(tmpDir, '.opencode', 'plugins', 'system-reminders.js'), 'utf-8')).toContain('../../.agents/hooks/refusals.mjs')
  })
})

describe('a repository\'s instruction files', () => {
  it('are left byte for byte as they were by a full install and a forced re-install', async () => {
    const own = {
      'AGENTS.md': '# Ours\n\nRead docs/rules.md.\n',
      'CLAUDE.md': 'See AGENTS.md.\n',
      'ARCHITECTURE.md': '# Architecture\n',
      'DESIGN.md': '# Design\n',
    }
    for (const [name, text] of Object.entries(own)) fs.writeFileSync(path.join(tmpDir, name), text)
    await copyContent(CONTENT_DIR, tmpDir, 'github', { onboarding: true })
    await installSkills({ onboarding: true, cwd: tmpDir })
    await copyContent(CONTENT_DIR, tmpDir, 'github', { onboarding: true, forceOverwrite: true })
    await installSkills({ onboarding: true, forceOverwrite: true, cwd: tmpDir })
    for (const [name, text] of Object.entries(own)) expect(fs.readFileSync(path.join(tmpDir, name), 'utf-8'), name).toBe(text)
  })

  it('are not created when the repository has none', async () => {
    await copyContent(CONTENT_DIR, tmpDir, 'github', { onboarding: true })
    await installSkills({ onboarding: true, cwd: tmpDir })
    for (const name of ['AGENTS.md', 'CLAUDE.md', 'ARCHITECTURE.md', 'DESIGN.md']) expect(installed(name), name).toBe(false)
    expect(installed('.agents', 'KIT.md')).toBe(true)
  })
})

describe('installSkills on update', () => {
  it('replaces shipped skills and keeps every skill the kit does not ship', async () => {
    const skillsDir = path.join(tmpDir, '.agents', 'skills')
    // Drafted by make-guardrails, and the project's own: neither is the kit's to touch.
    for (const [name, text] of [['guardrails-project', '# Project guardrails\n\n- Rule 1\n'], ['project-workflow', 'user-owned']]) {
      fs.mkdirSync(path.join(skillsDir, name), { recursive: true })
      fs.writeFileSync(path.join(skillsDir, name, 'SKILL.md'), text)
    }

    await installSkills({ forceOverwrite: true, cwd: tmpDir })

    expect(fs.readFileSync(path.join(skillsDir, 'guardrails-project', 'SKILL.md'), 'utf-8')).toContain('Rule 1')
    expect(fs.readFileSync(path.join(skillsDir, 'project-workflow', 'SKILL.md'), 'utf-8')).toBe('user-owned')
    expect(fs.existsSync(path.join(skillsDir, 'plan-run', 'SKILL.md'))).toBe(true)
  })
})

describe('resolvePlatform accepts every platforms.json value', () => {
  it.each(['github', 'azure', 'jira', 'gitlab', 'browser', 'none'])('keeps %s', value => {
    expect(resolvePlatform(value)).toBe(value)
  })

  it('falls back to github for unknown/missing values', () => {
    expect(resolvePlatform('bitbucket')).toBe('github')
    expect(resolvePlatform(undefined)).toBe('github')
  })
})
