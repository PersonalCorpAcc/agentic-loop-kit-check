import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('./shared.js', () => ({ readKitConfig: vi.fn() }))
vi.mock('../steps/copy/index.js', () => ({ copyContentStep: vi.fn() }))
vi.mock('../steps/models/write.js', () => ({ writeModelsToConfigs: vi.fn() }))
vi.mock('../steps/tools/patch-guardrails.js', () => ({ patchGuardrails: vi.fn() }))
vi.mock('../steps/metadata/index.js', () => ({ writeKitConfig: vi.fn() }))
vi.mock('../lib/process.js', () => ({ exit: vi.fn() }))
vi.mock('../steps/config/strict.js', () => ({ reportStrict: vi.fn(async () => ({ present: false, strict: true })) }))

import { readKitConfig } from './shared.js'
import { copyContentStep } from '../steps/copy/index.js'
import { patchGuardrails } from '../steps/tools/patch-guardrails.js'
import { runUpdate } from './update.js'

describe('runUpdate()', () => {
  let project
  beforeEach(() => {
    vi.clearAllMocks()
    project = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-update-'))
    readKitConfig.mockResolvedValue({
      platform: { backlog: 'github', repo: 'github' },
      agents: { maxConcurrent: 3 },
      tools: { humanizer: true },
    })
  })

  afterEach(() => {
    fs.rmSync(project, { recursive: true, force: true })
  })

  it('restores every saved optional tool selection', async () => {
    await runUpdate({ cwd: project })

    expect(copyContentStep).toHaveBeenCalledWith(
      { backlogPlatform: 'github', repoPlatform: 'github' },
      expect.objectContaining({ updateMode: true, cwd: project }),
    )
    expect(copyContentStep.mock.calls[0][1].forceOverwrite).toBeUndefined()
    expect(patchGuardrails).toHaveBeenCalledWith(expect.objectContaining({ humanizer: true }), { cwd: project })
    expect(readKitConfig).toHaveBeenCalledWith(project)
  })
})
