import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('execa', () => ({ execa: vi.fn(async () => ({ exitCode: 0, stdout: '' })) }))
vi.mock('./shared.js', () => ({ readKitConfig: vi.fn() }))
vi.mock('../lib/exec.js', () => ({
  header: vi.fn(), info: vi.fn(), success: vi.fn(), warn: vi.fn(), code: vi.fn(), commandExists: vi.fn(async () => true),
}))
vi.mock('../steps/platform/index.js', () => ({ checkPlatform: vi.fn() }))
vi.mock('../lib/process.js', () => ({ exit: vi.fn() }))

import fse from 'fs-extra'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { info } from '../lib/exec.js'
import { readKitConfig } from './shared.js'
import { runJoin } from './join.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const platforms = await fse.readJson(path.resolve(__dirname, '../presets/platforms.json'))

describe('join platform display names (feature 004, FR-033)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('every registry entry carries a displayName', () => {
    for (const p of platforms) expect(p.displayName, p.value).toBeTruthy()
  })

  it('prints the registry display names rather than a hard-coded pair', async () => {
    readKitConfig.mockResolvedValue({ platform: { backlog: 'jira', repo: 'gitlab' } })
    await runJoin().catch(() => {})
    const printed = info.mock.calls.map(c => c[0]).join('\n')
    const jira = platforms.find(p => p.value === 'jira').displayName
    const gitlab = platforms.find(p => p.value === 'gitlab').displayName
    expect(printed).toContain(`Checking platform: ${jira}`)
    expect(printed).toContain(`Checking platform: ${gitlab}`)
  })
})
