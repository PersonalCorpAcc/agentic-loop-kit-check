// Feature 007 KIT-09: `update --check` reports what update would refresh and what it would
// keep, writes nothing, and exits non-zero when the project differs from the kit.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

vi.mock('execa', () => ({ execa: vi.fn().mockResolvedValue({ exitCode: 0 }) }))
vi.mock('../lib/exec.js')

import { installSkills, recordInstalledSkills } from '../steps/copy/skills.js'
import { patchArchiveCommand } from '../steps/copy/commands.js'
import { copyContent, recordManagedContent } from '../lib/copy.js'
import { checkUpdate } from './update.js'
import { hashFile, manifestPath } from '../lib/update-manifest.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const CONTENT_DIR = path.resolve(__dirname, '../../payload')

let tmpDir
let logs
const file = (...parts) => path.join(tmpDir, ...parts)

async function install() {
  await copyContent(CONTENT_DIR, tmpDir, 'github', {})
  const { written } = await installSkills({ cwd: tmpDir })
  await patchArchiveCommand({ backlogPlatform: 'github', repoPlatform: 'github' }, tmpDir)
  await recordInstalledSkills(written, tmpDir)
  await recordManagedContent(CONTENT_DIR, tmpDir)
  logs.length = 0
}

function treeHash(dir) {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isFile()) out.push(path.join(entry.parentPath ?? entry.path, entry.name))
  }
  return out.sort().map((f) => `${f}:${fs.statSync(f).mtimeMs}`).join('\n')
}

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'update-check-'))
  logs = []
  vi.spyOn(console, 'log').mockImplementation((line) => logs.push(String(line)))
})

afterEach(() => {
  vi.restoreAllMocks()
  fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

describe('update --check', () => {
  it('is clean and exits 0 straight after an install', async () => {
    await install()
    expect(await checkUpdate({ json: true, cwd: tmpDir })).toBe(0)
    expect(JSON.parse(logs.join('\n'))).toEqual({ behind: [], kept: [] })
  })

  it('reports an outdated marker skill and an outdated command as behind, and writes nothing', async () => {
    await install()
    // What an older kit left: different content, recorded as the kit's own.
    fs.writeFileSync(file('.agents', 'skills', 'plan-archive', 'SKILL.md'), '# older plan-archive\n')
    await recordInstalledSkills(['plan-archive'], tmpDir)
    const manifestFile = file(manifestPath(tmpDir))
    const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf-8'))
    manifest.sources['.agents/skills/plan-archive/SKILL.md'] = 'an-older-source'
    const command = Object.keys(manifest.files).find((k) => k.startsWith('.agents/commands/'))
    fs.writeFileSync(file(...command.split('/')), 'older command\n')
    manifest.files[command] = await hashFile(file(...command.split('/')))
    fs.writeFileSync(manifestFile, JSON.stringify(manifest))
    const before = treeHash(tmpDir)

    expect(await checkUpdate({ json: true, cwd: tmpDir })).toBe(1)
    const report = JSON.parse(logs.join('\n'))
    expect(report.behind).toContainEqual({ path: '.agents/skills/plan-archive/SKILL.md', why: 'outdated' })
    expect(report.behind).toContainEqual({ path: command, why: 'outdated' })
    expect(report.kept).toEqual([])
    expect(treeHash(tmpDir)).toBe(before)
  })

  it('reports a file the project changed as kept, and a missing one as behind', async () => {
    await install()
    fs.appendFileSync(file('.agents', 'skills', 'plan-story', 'SKILL.md'), '\nOur own step.\n')
    fs.rmSync(file('.agents', 'skills', 'plan-run'), { recursive: true })

    expect(await checkUpdate({ cwd: tmpDir })).toBe(1)
    const text = logs.join('\n')
    expect(text).toContain('kept    .agents/skills/plan-story/SKILL.md (changed in this project)')
    expect(text).toMatch(/behind {2}\.agents\/skills\/plan-run\/SKILL\.md \(missing\)/)
  })
})
