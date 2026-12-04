// Feature 007 KIT-03: update preserved the marker skills (plan-archive, guardrails-generic)
// unconditionally, so a capability fix never reached an existing consumer and nothing
// said it was behind. Update now refreshes a marker skill the project has not changed,
// re-applies its patches, and lists the ones it kept.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

vi.mock('execa', () => ({ execa: vi.fn().mockResolvedValue({ exitCode: 0 }) }))
vi.mock('../../lib/exec.js')

import { installSkills, recordInstalledSkills } from './skills.js'
import { patchArchiveCommand } from './commands.js'
import { patchGuardrails } from '../tools/patch-guardrails.js'
import { readUpdateManifest, hashComparableFile } from '../../lib/update-manifest.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SHIPPED_ARCHIVE = fs.readFileSync(path.resolve(__dirname, '../../../payload/.agents/skills/plan-archive/SKILL.md'), 'utf-8')

let tmpDir
const skill = (name) => path.join(tmpDir, '.agents', 'skills', name, 'SKILL.md')
const manifestKey = (name) => `.agents/skills/${name}/SKILL.md`

async function install(opts = {}) {
  const result = await installSkills({ ...opts, cwd: tmpDir })
  await patchArchiveCommand({ backlogPlatform: 'github', repoPlatform: 'github' }, tmpDir)
  await recordInstalledSkills(result.written, tmpDir)
  return result
}

// What an older kit left behind: a different plan-archive, recorded as the kit's own.
async function ageArchive(text) {
  fs.writeFileSync(skill('plan-archive'), text)
  await recordInstalledSkills(['plan-archive'], tmpDir)
}

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'marker-skills-'))
})

afterEach(() => {
  vi.restoreAllMocks()
  fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

describe('marker skills on update', () => {
  it('records the installed, patched hash of every marker skill', async () => {
    const { written } = await install()
    expect([...written].sort()).toEqual(['guardrails-generic', 'plan-archive'])
    const manifest = await readUpdateManifest(tmpDir)
    expect(manifest.files[manifestKey('plan-archive')]).toBe(await hashComparableFile(skill('plan-archive')))
    // Patched, so not the shipped bytes: a source hash would read as "changed" for ever.
    expect(fs.readFileSync(skill('plan-archive'), 'utf-8')).not.toBe(SHIPPED_ARCHIVE)
  })

  it('refreshes a marker skill the project has not changed, and patches it again', async () => {
    await install()
    await ageArchive('# plan-archive from an older kit\n')

    const { written, preserved } = await install({ updateMode: true })

    expect(written).toContain('plan-archive')
    expect(preserved).toEqual([])
    const refreshed = fs.readFileSync(skill('plan-archive'), 'utf-8')
    expect(refreshed).not.toContain('older kit')
    expect(refreshed).toContain('gh ')
    const manifest = await readUpdateManifest(tmpDir)
    expect(manifest.files[manifestKey('plan-archive')]).toBe(await hashComparableFile(skill('plan-archive')))
  })

  it('keeps a marker skill the project changed, and says so', async () => {
    await install()
    fs.appendFileSync(skill('plan-archive'), '\nOur own archive rule.\n')

    const { written, preserved } = await install({ updateMode: true })

    expect(written).not.toContain('plan-archive')
    expect(preserved).toContainEqual({ name: 'plan-archive', reason: 'changed' })
    expect(fs.readFileSync(skill('plan-archive'), 'utf-8')).toContain('Our own archive rule.')
    // Still not blessed: the next update keeps it too.
    const again = await install({ updateMode: true })
    expect(again.preserved).toContainEqual({ name: 'plan-archive', reason: 'changed' })
  })

  it('keeps a marker skill installed before hashes were recorded', async () => {
    fs.mkdirSync(path.dirname(skill('plan-archive')), { recursive: true })
    fs.writeFileSync(skill('plan-archive'), '# plan-archive from before KIT-03\n')

    const { preserved } = await install({ updateMode: true })

    expect(preserved).toContainEqual({ name: 'plan-archive', reason: 'no-record' })
    expect(fs.readFileSync(skill('plan-archive'), 'utf-8')).toContain('before KIT-03')
  })

  it('records guardrails-generic after patching only while it is still the kit\'s copy', async () => {
    await install()
    await patchGuardrails({ rtk: true }, { cwd: tmpDir })
    let manifest = await readUpdateManifest(tmpDir)
    expect(manifest.files[manifestKey('guardrails-generic')]).toBe(await hashComparableFile(skill('guardrails-generic')))

    fs.appendFileSync(skill('guardrails-generic'), '\nA project rule.\n')
    await patchGuardrails({ rtk: false }, { cwd: tmpDir })
    manifest = await readUpdateManifest(tmpDir)
    expect(manifest.files[manifestKey('guardrails-generic')]).not.toBe(await hashComparableFile(skill('guardrails-generic')))
  })
})
