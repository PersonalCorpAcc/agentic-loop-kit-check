import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import path from 'path'
import os from 'os'
import fse from 'fs-extra'

// Use real fs-extra for file system tests (temp dirs)
import { checkManagedContent, copyContent, isManagedContentPath, isTemplateTest, removeRetiredPaths } from './copy.js'
import { hashComparableFile, hashFile, readUpdateManifest, writeUpdateManifest } from './update-manifest.js'

const tmpDir = () => fse.mkdtempSync(path.join(os.tmpdir(), 'kit-test-'))

describe('copy utils', () => {
  describe('copyContent()', () => {
    let src, dest

    beforeEach(async () => {
      src = tmpDir()
      dest = tmpDir()
    })

    afterEach(async () => {
      await fse.remove(src)
      await fse.remove(dest)
    })

    it('copies files that match neither platform exclusion', async () => {
      await fse.writeFile(path.join(src, 'AGENTS.md'), '# agents')
      await copyContent(src, dest, 'github')
      expect(await fse.pathExists(path.join(dest, 'AGENTS.md'))).toBe(true)
    })

    it('always excludes .bootstrap folder', async () => {
      await fse.ensureDir(path.join(src, '.bootstrap'))
      await fse.writeFile(path.join(src, '.bootstrap', 'secret.md'), 'internal')

      await copyContent(src, dest, 'github')

      expect(await fse.pathExists(path.join(dest, '.bootstrap', 'secret.md'))).toBe(false)
    })

    it('excludes plugin test files from generated projects', async () => {
      const pluginPath = path.join(src, '.opencode', 'plugins', 'example.test.js')
      await fse.ensureDir(path.dirname(pluginPath))
      await fse.writeFile(pluginPath, 'test source')

      await copyContent(src, dest, 'github')

      expect(await fse.pathExists(path.join(dest, '.opencode', 'plugins', 'example.test.js'))).toBe(false)
    })

    it('does not overwrite existing files', async () => {
      await fse.writeFile(path.join(src, 'AGENTS.md'), 'new content')
      await fse.writeFile(path.join(dest, 'AGENTS.md'), 'original content')

      await copyContent(src, dest, 'github')

      const content = await fse.readFile(path.join(dest, 'AGENTS.md'), 'utf-8')
      expect(content).toBe('original content')
    })

    it('copies github-specific files when platform is github', async () => {
      await fse.writeFile(path.join(src, 'agent-gh.md'), 'github agent')
      await copyContent(src, dest, 'github')
      expect(await fse.pathExists(path.join(dest, 'agent-gh.md'))).toBe(true)
    })

    it('copies azure-specific files when platform is azure', async () => {
      await fse.writeFile(path.join(src, 'agent-az.md'), 'azure agent')
      await copyContent(src, dest, 'azure')
      expect(await fse.pathExists(path.join(dest, 'agent-az.md'))).toBe(true)
    })

    it('never overwrites openspec/config.yaml even with forceOverwrite', async () => {
      await fse.ensureDir(path.join(src, 'openspec'))
      await fse.writeFile(path.join(src, 'openspec', 'config.yaml'), 'template')
      await fse.ensureDir(path.join(dest, 'openspec'))
      await fse.writeFile(path.join(dest, 'openspec', 'config.yaml'), 'user customized')

      await copyContent(src, dest, 'github', { forceOverwrite: true })

      const content = await fse.readFile(path.join(dest, 'openspec', 'config.yaml'), 'utf-8')
      expect(content).toBe('user customized')
    })

    it('never overwrites opencode.jsonc even with forceOverwrite', async () => {
      await fse.writeFile(path.join(src, 'opencode.jsonc'), '{"template":true}')
      await fse.writeFile(path.join(dest, 'opencode.jsonc'), '{"user":true}')

      await copyContent(src, dest, 'github', { forceOverwrite: true })

      const content = await fse.readFile(path.join(dest, 'opencode.jsonc'), 'utf-8')
      expect(JSON.parse(content).user).toBe(true)
    })

    it('updates an unchanged managed file when its source changes', async () => {
      const sourcePath = path.join(src, '.opencode', 'plugins', 'monitor.js')
      const destinationPath = path.join(dest, '.opencode', 'plugins', 'monitor.js')
      await fse.ensureDir(path.dirname(sourcePath))
      await fse.writeFile(sourcePath, 'v2')
      await fse.ensureDir(path.dirname(destinationPath))
      await fse.writeFile(destinationPath, 'v1')
      await writeUpdateManifest({ files: { '.opencode/plugins/monitor.js': await hashFile(destinationPath) } }, dest)

      await copyContent(src, dest, 'github', { updateMode: true })

      expect(await fse.readFile(destinationPath, 'utf-8')).toBe('v2')
    })

    it('preserves a modified managed file during update', async () => {
      const sourcePath = path.join(src, '.opencode', 'plugins', 'monitor.js')
      const destinationPath = path.join(dest, '.opencode', 'plugins', 'monitor.js')
      await fse.ensureDir(path.dirname(sourcePath))
      await fse.writeFile(sourcePath, 'v2')
      await fse.ensureDir(path.dirname(destinationPath))
      await fse.writeFile(destinationPath, 'user customization')
      await writeUpdateManifest({ files: { '.opencode/plugins/monitor.js': 'hash-of-v1' } }, dest)

      await copyContent(src, dest, 'github', { updateMode: true })

      expect(await fse.readFile(destinationPath, 'utf-8')).toBe('user customization')
    })

    it('does not overwrite existing unmanaged files during update', async () => {
      await fse.writeFile(path.join(src, 'AGENTS.md'), 'template')
      await fse.writeFile(path.join(dest, 'AGENTS.md'), 'project rules')

      await copyContent(src, dest, 'github', { updateMode: true })

      expect(await fse.readFile(path.join(dest, 'AGENTS.md'), 'utf-8')).toBe('project rules')
    })
  })

  describe('shipped scripts (feature 009 FR-033)', () => {
    it('manages .agents/scripts like the plugins, and leaves their tests in the kit', () => {
      expect(isManagedContentPath(path.join('.agents', 'scripts', 'diff-budget.mjs'))).toBe(true)
      expect(isTemplateTest(path.join('.agents', 'scripts', 'diff-budget.test.js'))).toBe(true)
      expect(isManagedContentPath('AGENTS.md')).toBe(false)
    })
  })

  describe('retired paths (feature 009 FR-031)', () => {
    let src, dest
    const RETIRED = ['.agents/skills/old-skill', '.opencode/commands/old.md']

    beforeEach(async () => {
      src = tmpDir()
      dest = tmpDir()
    })

    afterEach(async () => {
      await fse.remove(src)
      await fse.remove(dest)
    })

    async function install(relative, content) {
      const file = path.join(dest, relative)
      await fse.ensureDir(path.dirname(file))
      await fse.writeFile(file, content)
      return file
    }

    async function record(paths) {
      const files = {}
      for (const relative of paths) files[relative] = await hashComparableFile(path.join(dest, relative))
      await writeUpdateManifest({ version: 1, files, sources: { ...files } }, dest)
    }

    it('removes a retired path the kit wrote and nobody edited, and drops its records', async () => {
      await install('.agents/skills/old-skill/SKILL.md', 'old')
      await install('.agents/skills/old-skill/ref.md', 'ref')
      await install('.opencode/commands/old.md', 'wrapper')
      await record(['.agents/skills/old-skill/SKILL.md', '.agents/skills/old-skill/ref.md', '.opencode/commands/old.md'])

      expect(await removeRetiredPaths(dest, RETIRED)).toEqual({ removed: RETIRED, preserved: [] })
      expect(await fse.pathExists(path.join(dest, '.agents/skills/old-skill'))).toBe(false)
      expect(await fse.pathExists(path.join(dest, '.opencode/commands/old.md'))).toBe(false)
      const manifest = await readUpdateManifest(dest)
      expect(manifest.files).toEqual({})
      expect(manifest.sources).toEqual({})
    })

    it('keeps a retired path the project edited, or one the kit has no record of', async () => {
      await install('.agents/skills/old-skill/SKILL.md', 'old')
      await install('.opencode/commands/old.md', 'wrapper')
      await record(['.agents/skills/old-skill/SKILL.md'])
      await install('.agents/skills/old-skill/SKILL.md', 'old, with a project rule')

      expect(await removeRetiredPaths(dest, RETIRED)).toEqual({
        removed: [],
        preserved: [{ path: RETIRED[0], why: 'changed' }, { path: RETIRED[1], why: 'no-record' }],
      })
      expect(await fse.pathExists(path.join(dest, '.agents/skills/old-skill/SKILL.md'))).toBe(true)
      expect(await fse.pathExists(path.join(dest, '.opencode/commands/old.md'))).toBe(true)
    })

    it('keeps a retired skill whole when the project added a file to it', async () => {
      await install('.agents/skills/old-skill/SKILL.md', 'old')
      await record(['.agents/skills/old-skill/SKILL.md'])
      await install('.agents/skills/old-skill/notes.md', 'ours')
      expect((await removeRetiredPaths(dest, RETIRED)).preserved).toEqual([{ path: RETIRED[0], why: 'no-record' }])
    })

    it('reports under update --check what update would remove and what it would keep', async () => {
      await install('.agents/skills/old-skill/SKILL.md', 'old')
      await install('.opencode/commands/old.md', 'wrapper')
      await record(['.agents/skills/old-skill/SKILL.md', '.opencode/commands/old.md'])
      await install('.opencode/commands/old.md', 'edited')

      const { behind, kept } = await checkManagedContent(src, dest, RETIRED)
      expect(behind).toEqual([{ path: RETIRED[0], why: 'retired' }])
      expect(kept).toEqual([{ path: RETIRED[1], why: 'changed' }])
      expect(await fse.pathExists(path.join(dest, '.opencode/commands/old.md'))).toBe(true)
    })

    // Deep review D4: guardrails-project was retired as a shipped template, and the onboarding
    // set generates it as the repository's own; unrecorded, it kept update --check red for ever.
    it('leaves a generated guardrails-project alone, and still retires a copy the kit recorded', async () => {
      const generated = '.agents/skills/guardrails-project'
      await install(`${generated}/SKILL.md`, 'our rules')
      expect(await removeRetiredPaths(dest, [generated])).toEqual({ removed: [], preserved: [] })
      expect((await checkManagedContent(src, dest, [generated])).kept).toEqual([])
      await record([`${generated}/SKILL.md`])
      expect((await removeRetiredPaths(dest, [generated])).removed).toEqual([generated])
    })

    it('leaves nothing to do when a retired path is already gone', async () => {
      expect(await removeRetiredPaths(dest, RETIRED)).toEqual({ removed: [], preserved: [] })
    })
  })
})
