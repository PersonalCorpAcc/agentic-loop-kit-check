import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

vi.mock('../../lib/exec.js')
vi.mock('../../lib/process.js')

import { success } from '../../lib/exec.js'
import { writeModelsToConfigs } from './write.js'

describe('writeModelsToConfigs()', () => {
  let tmpDir

  beforeEach(() => {
    vi.clearAllMocks()
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'models-config-test-'))
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it('writes build model to opencode.jsonc', async () => {
    const opencodeJsonPath = path.join(tmpDir, 'opencode.jsonc')
    fs.writeFileSync(opencodeJsonPath, JSON.stringify({ theme: 'dark' }, null, 2), 'utf-8')

    await writeModelsToConfigs({ buildModel: 'build-model', cwd: tmpDir })

    const config = JSON.parse(fs.readFileSync(opencodeJsonPath, 'utf-8'))
    expect(config.model).toBe('build-model')
    expect(success).toHaveBeenCalledWith(expect.stringContaining('build-model'))
  })


  it('removes the default model when no build model is passed', async () => {
    const opencodeJsonPath = path.join(tmpDir, 'opencode.jsonc')
    fs.writeFileSync(opencodeJsonPath, JSON.stringify({ model: 'old-model', theme: 'dark' }, null, 2), 'utf-8')

    await writeModelsToConfigs({ buildModel: null, cwd: tmpDir })

    expect(JSON.parse(fs.readFileSync(opencodeJsonPath, 'utf-8'))).toEqual({ theme: 'dark' })
    expect(success).not.toHaveBeenCalled()
  })
})

describe('writeModelsToConfigs keeps opencode.jsonc strict (feature 004, FR-023)', () => {
  it('parses with JSON.parse after writing a model to a strict file', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'models-strict-'))
    try {
      const file = path.join(tmp, 'opencode.jsonc')
      fs.writeFileSync(file, JSON.stringify({ skills: { paths: ['.agents/skills'] }, provider: { local: { api: 'http://host/v1' } } }, null, 2))
      await writeModelsToConfigs({ buildModel: 'p/m', cwd: tmp })
      const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'))
      expect(parsed.model).toBe('p/m')
      expect(parsed.provider.local.api).toBe('http://host/v1')
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })
})
