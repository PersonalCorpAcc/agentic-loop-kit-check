import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fse from 'fs-extra'
import os from 'node:os'
import path from 'node:path'
import { moveToKitNames } from './migrate.js'

// Deep review R1 (01/12/2026): nothing installed is called harness any more, with no alias, so an
// older install is moved to the new names once, by the first update that meets it.
describe('moving an older install to the kit names', () => {
  let dir
  beforeEach(() => { dir = fse.mkdtempSync(path.join(os.tmpdir(), 'kit-migrate-')) })
  afterEach(() => fse.removeSync(dir))

  it('moves the config and manifest into .agents and renames the OpenCode state, once', async () => {
    fse.outputJsonSync(path.join(dir, '.opencode', 'harness.json'), { platform: { repo: 'github' } })
    fse.outputJsonSync(path.join(dir, '.opencode', 'harness-managed.json'), { version: 1, files: {} })
    fse.outputJsonSync(path.join(dir, '.opencode', 'harness.user.json'), {})
    const moved = await moveToKitNames(dir)
    expect(moved).toContain('.opencode/harness.json -> .agents/kit.json')
    expect(fse.readJsonSync(path.join(dir, '.agents', 'kit.json')).platform.repo).toBe('github')
    expect(fse.pathExistsSync(path.join(dir, '.agents', 'kit-managed.json'))).toBe(true)
    expect(fse.pathExistsSync(path.join(dir, '.opencode', 'kit.user.json'))).toBe(true)
    expect(fse.pathExistsSync(path.join(dir, '.opencode', 'harness.json'))).toBe(false)
    expect(await moveToKitNames(dir)).toEqual([])
  })

  it('renames HARNESS- markers to KIT- markers, and never overwrites a file already moved', async () => {
    const skill = path.join(dir, '.agents', 'skills', 'plan-story', 'SKILL.md')
    fse.outputFileSync(skill, 'a\n<!-- HARNESS-OPTIMISATION-MEMORY-START -->\nx\n<!-- HARNESS-OPTIMISATION-MEMORY-END -->\n')
    fse.outputJsonSync(path.join(dir, '.opencode', 'harness.json'), { old: true })
    fse.outputJsonSync(path.join(dir, '.agents', 'kit.json'), { new: true })
    await moveToKitNames(dir)
    expect(fse.readFileSync(skill, 'utf-8')).toContain('<!-- KIT-OPTIMISATION-MEMORY-START -->')
    expect(fse.readFileSync(skill, 'utf-8')).not.toContain('HARNESS-')
    expect(fse.readJsonSync(path.join(dir, '.agents', 'kit.json'))).toEqual({ new: true })
  })
})
