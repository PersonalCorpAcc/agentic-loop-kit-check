// Feature 004 FR-023, 007 T187 (03 G8): memory.js writes the root opencode.jsonc and was the one
// writer of it with no test that the result still parses strictly.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('execa', () => ({ execa: vi.fn(async () => ({ exitCode: 0 })) }))
vi.mock('../../lib/exec.js')
vi.mock('./skills-lock.js', () => ({ addSkillToLock: vi.fn(async () => {}) }))

import { installMemory } from './memory.js'

let cwd

beforeEach(() => {
  cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-'))
})

afterEach(() => {
  vi.restoreAllMocks()
  fs.rmSync(cwd, { recursive: true, force: true })
})

const config = () => fs.readFileSync(path.join(cwd, 'opencode.jsonc'), 'utf-8')

describe('installMemory and opencode.jsonc', () => {
  it('leaves a strict configuration strict, every existing key kept', async () => {
    fs.writeFileSync(path.join(cwd, 'opencode.jsonc'), `${JSON.stringify({ model: 'm', mcp: { other: { type: 'remote' } } }, null, 2)}\n`)
    expect(await installMemory({ skipHeader: true, cwd })).toEqual({ optedIn: true, installed: true })
    const parsed = JSON.parse(config())
    expect(parsed.model).toBe('m')
    expect(parsed.mcp.other).toEqual({ type: 'remote' })
    expect(parsed.mcp.agentmemory).toMatchObject({ type: 'local', command: ['npx', '-y', '@agentmemory/mcp'] })
  })

  it('writes strict JSON when there was no configuration', async () => {
    await installMemory({ skipHeader: true, cwd })
    expect(JSON.parse(config()).mcp.agentmemory.enabled).toBe(true)
  })

  it('refuses a configuration it cannot parse, leaving it untouched', async () => {
    fs.writeFileSync(path.join(cwd, 'opencode.jsonc'), '{"a" 1}')
    expect(await installMemory({ skipHeader: true, cwd })).toEqual({ optedIn: true, installed: false })
    expect(config()).toBe('{"a" 1}')
  })
})
