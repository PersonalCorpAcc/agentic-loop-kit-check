import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { stripComments } from 'jsonc-parser'

vi.mock('../../lib/exec.js')

import { warn } from '../../lib/exec.js'
import { checkStrict, repairStrict, reportStrict, runStrictConfig } from './strict.js'

let cwd

const COMMENTED = `{
  // the model line
  "model": "opencode/big-pickle",
  /* a block comment */
  "provider": { "local": { "api": "http://host:8080/v1" } },
  "skills": { "paths": [".agents/skills"] }
}
`

beforeEach(() => {
  cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'strict-config-'))
})

afterEach(() => {
  fs.rmSync(cwd, { recursive: true, force: true })
})

describe('checkStrict / repairStrict', () => {
  it('reports strict JSON as strict and a missing file as absent', async () => {
    expect(await checkStrict(cwd)).toEqual({ present: false, strict: true, commentLines: 0 })
    fs.writeFileSync(path.join(cwd, 'opencode.jsonc'), '{"a": 1}\n')
    expect(await checkStrict(cwd)).toMatchObject({ present: true, strict: true })
  })

  it('detects comments and repairs by removing only them, keeping the URL', async () => {
    fs.writeFileSync(path.join(cwd, 'opencode.jsonc'), COMMENTED)
    const state = await checkStrict(cwd)
    expect(state).toMatchObject({ present: true, strict: false })
    expect(state.commentLines).toBe(2)

    const result = await repairStrict(cwd)
    expect(result.repaired).toBe(true)
    const after = fs.readFileSync(path.join(cwd, 'opencode.jsonc'), 'utf-8')
    const parsed = JSON.parse(after)
    expect(parsed).toEqual(JSON.parse(stripComments(COMMENTED)))
    expect(parsed.provider.local.api).toBe('http://host:8080/v1')
  })

  it('leaves the file untouched when it does not parse even without comments', async () => {
    const broken = '{ // c\n "a": \n}'
    fs.writeFileSync(path.join(cwd, 'opencode.jsonc'), broken)
    const result = await repairStrict(cwd)
    expect(result.repaired).toBe(false)
    expect(fs.readFileSync(path.join(cwd, 'opencode.jsonc'), 'utf-8')).toBe(broken)
  })
})

// Feature 007 T187 (03 G9): any parse failure was reported as comments, with a count that could be zero.
describe('naming what is wrong', () => {
  it('tells comments, trailing commas and a syntax error apart', async () => {
    const file = path.join(cwd, 'opencode.jsonc')
    fs.writeFileSync(file, '{"a": 1, "b": [1, 2,],}\n')
    expect(await checkStrict(cwd)).toMatchObject({ strict: false, reason: 'trailing-commas', commentLines: 0 })
    fs.writeFileSync(file, COMMENTED)
    expect(await checkStrict(cwd)).toMatchObject({ reason: 'comments', commentLines: 2 })
    fs.writeFileSync(file, '{"a": 1 "b": 2}\n')
    expect(await checkStrict(cwd)).toMatchObject({ reason: 'invalid', commentLines: 0 })
  })

  it('says so in the advice and the check, and repairs trailing commas', async () => {
    const file = path.join(cwd, 'opencode.jsonc')
    fs.writeFileSync(file, '{"a": 1,}\n')
    vi.mocked(warn).mockClear()
    await reportStrict(cwd)
    expect(vi.mocked(warn).mock.calls[0][0]).toMatch(/^opencode\.jsonc contains trailing commas;/)
    expect(await runStrictConfig({ check: true, cwd })).toBe(2)
    expect(vi.mocked(warn).mock.calls[1][0]).toBe('opencode.jsonc contains trailing commas.')
    expect(await runStrictConfig({ cwd })).toBe(0)
    expect(JSON.parse(fs.readFileSync(file, 'utf-8'))).toEqual({ a: 1 })

    fs.writeFileSync(file, '{"a" 1}\n')
    vi.mocked(warn).mockClear()
    await reportStrict(cwd)
    expect(vi.mocked(warn).mock.calls[0][0]).toMatch(/is not valid JSON \(parse error at offset \d+\).*Fix it by hand\.$/)
    expect(vi.mocked(warn).mock.calls[0][0]).not.toMatch(/comments/)
  })
})

describe('runStrictConfig', () => {
  it('exits 2 on --check with comments, 0 when strict, and repairs without --check', async () => {
    fs.writeFileSync(path.join(cwd, 'opencode.jsonc'), COMMENTED)
    expect(await runStrictConfig({ check: true, cwd })).toBe(2)
    expect(fs.readFileSync(path.join(cwd, 'opencode.jsonc'), 'utf-8')).toBe(COMMENTED)
    expect(await runStrictConfig({ cwd })).toBe(0)
    expect(await runStrictConfig({ check: true, cwd })).toBe(0)
  })
})
