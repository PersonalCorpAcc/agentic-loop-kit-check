import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

vi.mock('execa', () => ({
  execa: vi.fn(),
}))

import { execa } from 'execa'
import { ensureGitLongpaths, readKitConfig } from './shared.js'

describe('readKitConfig()', () => {
  let tmpDir

  beforeEach(() => {
    vi.clearAllMocks()
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shared-test-'))
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it('returns null when config file does not exist', async () => {
    const result = await readKitConfig(tmpDir)

    expect(result).toBeNull()
  })

  it('returns parsed config when file exists', async () => {
    const configDir = path.join(tmpDir, '.agents')
    fs.mkdirSync(configDir)
    fs.writeFileSync(
      path.join(configDir, 'kit.json'),
      JSON.stringify({ version: 2, platform: { repo: 'github' } }),
      'utf-8'
    )

    const result = await readKitConfig(tmpDir)

    expect(result).not.toBeNull()
    expect(result.version).toBe(2)
    expect(result.platform.repo).toBe('github')
  })

  it('returns null when file contains invalid JSON', async () => {
    const configDir = path.join(tmpDir, '.agents')
    fs.mkdirSync(configDir)
    fs.writeFileSync(
      path.join(configDir, 'kit.json'),
      'not valid json',
      'utf-8'
    )

    const result = await readKitConfig(tmpDir)

    expect(result).toBeNull()
  })
})

describe('ensureGitLongpaths()', () => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')

  beforeEach(() => {
    vi.clearAllMocks()
    Object.defineProperty(process, 'platform', { value: 'win32' })
  })

  afterEach(() => {
    Object.defineProperty(process, 'platform', platform)
  })

  it('leaves git alone off Windows, where core.longpaths means nothing', async () => {
    Object.defineProperty(process, 'platform', { value: 'linux' })

    expect(await ensureGitLongpaths('/repo')).toBe(false)
    expect(execa).not.toHaveBeenCalled()
  })

  it('configures core.longpaths in a git repository', async () => {
    execa
      .mockResolvedValueOnce({ exitCode: 0, stdout: 'true' })
      .mockResolvedValueOnce({ exitCode: 0, stdout: '', stderr: '' })

    const result = await ensureGitLongpaths('C:/repo')

    expect(result).toBe(true)
    expect(execa).toHaveBeenNthCalledWith(1, 'git', ['rev-parse', '--is-inside-work-tree'], {
      cwd: 'C:/repo',
      reject: false,
    })
    expect(execa).toHaveBeenNthCalledWith(2, 'git', ['config', 'core.longpaths', 'true'], {
      cwd: 'C:/repo',
      reject: false,
    })
  })

  it('skips configuration outside a git repository', async () => {
    execa.mockResolvedValueOnce({ exitCode: 1, stdout: '', stderr: '' })

    const result = await ensureGitLongpaths('C:/not-a-repo')

    expect(result).toBe(false)
    expect(execa).toHaveBeenCalledTimes(1)
  })
})
