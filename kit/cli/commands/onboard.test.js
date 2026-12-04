// Feature 009 FR-040: the onboarding set is installed only when a project asks for it, with the
// single-step `onboard` command, and the choice is recorded so update keeps the set current.
import { describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

vi.mock('./shared.js', () => ({ readKitConfig: vi.fn(async () => ({ platform: { backlog: 'github', repo: 'github' }, agents: { maxConcurrent: 2 } })) }))
vi.mock('../steps/copy/index.js', () => ({ copyContentStep: vi.fn(async () => {}) }))
vi.mock('../steps/metadata/index.js', () => ({ writeKitConfig: vi.fn(async () => {}) }))

import { runSingleCommand } from './single.js'
import { copyContentStep } from '../steps/copy/index.js'
import { writeKitConfig } from '../steps/metadata/index.js'
import { ONBOARDING_SKILLS, RETIRED_PATHS } from '../lib/paths.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

describe('the onboard command', () => {
  it('installs with the onboarding set and records the choice', async () => {
    expect(await runSingleCommand('onboard')).toBe(true)
    expect(copyContentStep).toHaveBeenCalledWith({ backlogPlatform: 'github', repoPlatform: 'github' }, expect.objectContaining({ onboarding: true }))
    expect(writeKitConfig).toHaveBeenCalledWith(expect.objectContaining({ onboarding: true, maxConcurrentAgents: 2 }))
  })

  it('is listed in the help, and the removed steps are not', () => {
    const help = fs.readFileSync(path.resolve(__dirname, '../index.js'), 'utf-8')
    expect(help).toMatch(/console\.log\(' {2}onboard /)
    expect(help).not.toMatch(/console\.log\(' {2}(clean|browser) /)
  })

  it('does not exist as a clean or browser step any more', async () => {
    expect(await runSingleCommand('clean')).toBe(false)
    expect(await runSingleCommand('browser')).toBe(false)
  })
})

// Feature 009 FR-031 and FR-037: what the kit stopped shipping is retired from a consumer when
// unedited, and nothing a repository owns is ever on that list.
describe('the retired paths', () => {
  it('name the skills and commands the kit no longer ships', () => {
    const shipped = new Set(fs.readdirSync(path.resolve(__dirname, '../../payload/.agents/skills')))
    for (const retired of RETIRED_PATHS.filter(p => /^\.agents\/skills\/[^/]+$/.test(p))) {
      expect(shipped.has(retired.split('/').pop()), retired).toBe(false)
    }
    expect(RETIRED_PATHS).toEqual(expect.arrayContaining(['.agents/skills/ops-ship', '.agents/skills/userstory', '.opencode/commands/repo-help.md']))
  })

  it('never name a repository\'s instruction files or the onboarding set', () => {
    for (const name of ['AGENTS.md', 'CLAUDE.md', 'ARCHITECTURE.md', 'DESIGN.md']) expect(RETIRED_PATHS).not.toContain(name)
    for (const name of ONBOARDING_SKILLS) expect(RETIRED_PATHS).not.toContain(`.agents/skills/${name}`)
  })
})
