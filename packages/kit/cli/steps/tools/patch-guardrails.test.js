import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../lib/exec.js')

import { patchGuardrails } from './patch-guardrails.js'

let tmpDir

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'guardrails-patch-'))
  fs.mkdirSync(path.join(tmpDir, '.agents', 'skills', 'plan-implement'), { recursive: true })
  fs.writeFileSync(
    path.join(tmpDir, '.agents', 'skills', 'plan-implement', 'SKILL.md'),
    '<!-- KIT-OPTIMISATION-CODEGRAPH-START -->\nstale CodeGraph guidance\n<!-- KIT-OPTIMISATION-CODEGRAPH-END -->\n\n<!-- KIT-OPTIMISATION-MEMORY-START -->\nstale memory guidance\n<!-- KIT-OPTIMISATION-MEMORY-END -->\n',
  )
})

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true })
})

describe('patchGuardrails optional tool sections', () => {
  it('injects selected guidance and clears unselected guidance', async () => {
    await patchGuardrails({ codegraph: true, memory: false }, { cwd: tmpDir })

    const content = fs.readFileSync(path.join(tmpDir, '.agents', 'skills', 'plan-implement', 'SKILL.md'), 'utf-8')
    expect(content).toContain('Use `codegraph_explore` to refine relevant symbols')
    expect(content).not.toContain('Use Agentmemory MCP tools')
    expect(content).not.toContain('stale memory guidance')
  })

  it('migrates caveman guidance to the selected Simple English skill', async () => {
    const guardrailsDir = path.join(tmpDir, '.agents', 'skills', 'guardrails-generic')
    fs.mkdirSync(guardrailsDir, { recursive: true })
    fs.writeFileSync(
      path.join(guardrailsDir, 'SKILL.md'),
      '<!-- KIT-GUARDRAILS-CAVEMAN-START -->\nlegacy guidance\n<!-- KIT-GUARDRAILS-CAVEMAN-END -->\n',
    )

    await patchGuardrails({ simpleEnglish: true }, { cwd: tmpDir })

    const content = fs.readFileSync(path.join(guardrailsDir, 'SKILL.md'), 'utf-8')
    expect(content).toContain('KIT-GUARDRAILS-SIMPLE-ENGLISH-START')
    expect(content).toContain('skill("simple-english")')
    expect(content).not.toContain('legacy guidance')
  })
})
