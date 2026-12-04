import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('../../lib/exec.js')
vi.mock('../../lib/copy.js')
vi.mock('../../lib/process.js')
vi.mock('./agents.js')
vi.mock('./skills.js')
vi.mock('../engines/engine-adapters.js')
vi.mock('./commands.js')
vi.mock('../engines/opencode-json.js')
vi.mock('./fullstack-engineer.js')
vi.mock('../config/strict.js')

import { copyContent, removeRetiredPaths } from '../../lib/copy.js'
import { error, info, warn } from '../../lib/exec.js'
import { copyContentStep } from './index.js'
import { exit } from '../../lib/process.js'
import { StepError } from '../../lib/errors.js'
import { installSkills, recordInstalledSkills } from './skills.js'
import { writeEngineAdapters } from '../engines/engine-adapters.js'

const copyContentMock = vi.mocked(copyContent)
const errorMock = vi.mocked(error)
const exitMock = vi.mocked(exit)

describe('copyContentStep()', () => {

  // A project of its own: with `error` and `exit` mocked, a step that failed writing into the
  // kit's own folder used to pass these tests unseen (found with T188).
  let project
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(removeRetiredPaths).mockResolvedValue({ removed: [], preserved: [] })
    vi.mocked(installSkills).mockResolvedValue({ written: [], preserved: [] })
    project = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-copy-step-'))
    fs.mkdirSync(path.join(project, '.opencode'))
  })

  afterEach(() => {
    vi.restoreAllMocks()
    fs.rmSync(project, { recursive: true, force: true })
  })

  it('calls copyContent with the correct platform and prints success', async () => {
    copyContentMock.mockResolvedValue(undefined)

    await copyContentStep('github', { cwd: project })

    expect(copyContentMock).toHaveBeenCalledWith(
      expect.stringContaining('payload'),
      project,
      'github',
      { cwd: project }
    )
  })

  it('calls copyContent with azure platform', async () => {
    copyContentMock.mockResolvedValue(undefined)

    await copyContentStep('azure', { cwd: project })

    expect(copyContentMock).toHaveBeenCalledWith(
      expect.stringContaining('payload'),
      project,
      'azure',
      { cwd: project }
    )
  })

  it('calls copyContent with none platform', async () => {
    copyContentMock.mockResolvedValue(undefined)

    await copyContentStep('none', { cwd: project })

    expect(copyContentMock).toHaveBeenCalledWith(
      expect.stringContaining('payload'),
      project,
      'none',
      { cwd: project }
    )
  })

  // Feature 007 T188: a step throws a typed error and only the command boundary exits.
  it('throws a StepError naming the cause when copyContent throws, and exits nothing itself', async () => {
    copyContentMock.mockRejectedValue(new Error('disk full'))

    const failure = await copyContentStep('github', { cwd: project }).catch(err => err)

    expect(failure).toBeInstanceOf(StepError)
    expect(failure.message).toBe('Failed to copy content: disk full')
    expect(failure.exitCode).toBe(1)
    expect(exitMock).not.toHaveBeenCalled()
  })

  it('copies into the project it is given, not the working directory', async () => {
    const given = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-copy-dest-'))
    try {
      copyContentMock.mockResolvedValue(undefined)
      await copyContentStep('github', { cwd: given, engines: ['claude'] })
      expect(errorMock.mock.calls).toEqual([])
      expect(copyContentMock).toHaveBeenCalledWith(expect.any(String), given, 'github', expect.objectContaining({ cwd: given }))
      expect(vi.mocked(writeEngineAdapters)).toHaveBeenCalledWith(given, ['claude'])
      expect(vi.mocked(installSkills)).toHaveBeenCalledWith(expect.objectContaining({ cwd: given }))
      expect(vi.mocked(recordInstalledSkills)).toHaveBeenCalledWith([], given)
    } finally {
      fs.rmSync(given, { recursive: true, force: true })
    }
  })

  it('writes the engine adapters into the project once the skills are installed (KIT-05)', async () => {
    const project = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-copy-'))
    fs.mkdirSync(path.join(project, '.opencode'))
    try {
      copyContentMock.mockResolvedValue(undefined)
      vi.mocked(installSkills).mockResolvedValue({ written: [], preserved: [] })

      await copyContentStep('github', { updateMode: true, cwd: project })

      expect(errorMock.mock.calls).toEqual([])
      expect(exitMock).not.toHaveBeenCalled()
      expect(vi.mocked(writeEngineAdapters)).toHaveBeenCalledWith(project, ["opencode", "claude"])
      expect(vi.mocked(writeEngineAdapters).mock.invocationCallOrder[0])
        .toBeGreaterThan(vi.mocked(recordInstalledSkills).mock.invocationCallOrder[0])
    } finally {
      fs.rmSync(project, { recursive: true, force: true })
    }
  })

  it('removes retired paths on update only, and names each one it kept (feature 009 FR-031)', async () => {
    const project = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-copy-'))
    fs.mkdirSync(path.join(project, '.opencode'))
    try {
      copyContentMock.mockResolvedValue(undefined)
      vi.mocked(installSkills).mockResolvedValue({ written: [], preserved: [] })
      vi.mocked(removeRetiredPaths).mockResolvedValue({ removed: ['.opencode/commands/old.md'], preserved: [{ path: '.agents/skills/old', why: 'changed' }] })

      await copyContentStep('github', { cwd: project })
      expect(vi.mocked(removeRetiredPaths)).not.toHaveBeenCalled()

      await copyContentStep('github', { updateMode: true, cwd: project })
      expect(vi.mocked(removeRetiredPaths)).toHaveBeenCalledWith(project)
      expect(vi.mocked(info).mock.calls.flat().join('\n')).toContain('Removed .opencode/commands/old.md')
      expect(vi.mocked(warn).mock.calls.flat().join('\n')).toMatch(/Kept \.agents\/skills\/old: .*this project changed it/)
    } finally {
      fs.rmSync(project, { recursive: true, force: true })
    }
  })
})
