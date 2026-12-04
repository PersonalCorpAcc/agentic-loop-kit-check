import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseInstallArgs } from './install.js'
import { forEngines } from '../lib/paths.js'

const cli = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'index.js')

// Deep review D6 and R1 (01/12/2026): the evals and the served repositories wrote the kit's files
// by hand, because the wizard asks questions and update needs a saved config; and every repository
// got every engine's files whatever it ran.
describe('kit install --yes', () => {
  it('needs --yes, and names what it accepts', () => {
    expect(parseInstallArgs(['--engine', 'claude']).error).toMatch(/--yes/)
    expect(parseInstallArgs(['--yes'])).toEqual({ engines: [], platform: 'github' })
    expect(parseInstallArgs(['--yes', '--engine', 'copilot']).error).toMatch(/one of: opencode, claude/)
    expect(parseInstallArgs(['--yes', '--engine', 'claude', '--engine', 'opencode', '--platform', 'azure']))
      .toEqual({ engines: ['claude', 'opencode'], platform: 'azure' })
  })

  it('installs only the chosen engine’s files, and a project config update then finds current', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-install-'))
    try {
      spawnSync('git', ['init', '-q'], { cwd: dir })
      const install = spawnSync(process.execPath, [cli, 'install', '--yes', '--engine', 'claude'], { cwd: dir, encoding: 'utf-8' })
      expect(install.status, install.stdout + install.stderr).toBe(0)
      expect(fs.existsSync(path.join(dir, '.agents', 'skills', 'plan-run', 'SKILL.md'))).toBe(true)
      expect(fs.existsSync(path.join(dir, '.claude', 'skills', 'plan-run', 'SKILL.md'))).toBe(true)
      expect(fs.existsSync(path.join(dir, '.opencode'))).toBe(false)
      expect(fs.existsSync(path.join(dir, 'opencode.jsonc'))).toBe(false)
      expect(JSON.parse(fs.readFileSync(path.join(dir, '.agents', 'kit.json'), 'utf-8')).engines).toEqual(['claude'])
      const check = spawnSync(process.execPath, [cli, 'update', '--check'], { cwd: dir, encoding: 'utf-8' })
      expect(check.status, check.stdout + check.stderr).toBe(0)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }, 120_000)

  it('keeps every engine for a config written before the choice existed', () => {
    expect(forEngines('.opencode/plugins/x.js', undefined)).toBe(true)
    expect(forEngines('.opencode/plugins/x.js', ['claude'])).toBe(false)
    expect(forEngines('opencode.jsonc', ['claude'])).toBe(false)
    expect(forEngines('.agents/skills/plan-run/SKILL.md', ['claude'])).toBe(true)
  })
})
