import fse from 'fs-extra'
import path from 'path'
import { GENERATABLE_PATHS, MARKER_SKILLS, ONBOARDING_SKILLS, REPOSITORY_OWNED_WHEN_UNRECORDED, RETIRED_PATHS, forEngines } from './paths.js'
import { canUpdateManagedFile, hashComparableFile, matchesRecorded, readUpdateManifest, recordManagedFile, writeUpdateManifest } from './update-manifest.js'

// Folders never copied (skills handled separately by installSkills, .bootstrap is internal tooling)
const ALWAYS_EXCLUDE = ['.bootstrap', 'skills', 'node_modules']

// Files never overwritten even with forceOverwrite: user owns these.
// The CLI ships templates, but init / the wizard / the user populate them
// with project-specific content. Overwriting on update would destroy user work.
const NEVER_OVERWRITE = [
  `openspec${path.sep}config.yaml`,
  'opencode.jsonc',
]

// The onboarding set's commands, which install with its skills only when the project asked (009 FR-040).
const ONBOARDING_COMMANDS = new Set(ONBOARDING_SKILLS.map(name => `.agents/commands/${name}.md`))

// Plugins and scripts ship beside their tests; the tests stay in the kit.
const SHIPPED_CODE_DIRS = ['.opencode/plugins/', '.agents/scripts/', '.agents/hooks/']

export function isTemplateTest(relativePath) {
  const normalized = relativePath.split(path.sep).join('/')
  return SHIPPED_CODE_DIRS.some(dir => normalized.startsWith(dir)) && relativePath.endsWith('.test.js')
}

export function isManagedContentPath(relativePath) {
  const normalized = relativePath.split(path.sep).join('/')
  if (SHIPPED_CODE_DIRS.some(dir => normalized.startsWith(dir))) return true
  if (normalized === '.opencode/tui/subagents.tsx') return true
  if (normalized === '.agents/KIT.md') return true
  if (normalized.startsWith('.agents/commands/')) return true
  return normalized === 'openspec/specs/.gitkeep' || normalized === 'openspec/changes/archive/.gitkeep'
}

/**
 * Feature 004 FR-029 (feature 007 T213, 03 G10): every payload path is classified, and a new one
 * that is not fails a test rather than being copied by whatever rule it happens to meet.
 * - `managed`: the kit's; recorded by hash, refreshed by `update` while the project has not
 *   changed it (the copy step's managed paths, and every skill but the marker skills).
 * - `marker`: a skill the kit patches between markers after copying (MARKER_SKILLS).
 * - `generatable`: a seed, written when absent and then the project's (GENERATABLE_PATHS).
 * A plugin's or script's own test is not shipped and has no class. Anything else is `null`.
 */
export function classifyPayloadPath(relativePath) {
  const normalized = relativePath.split(path.sep).join('/')
  if (isTemplateTest(normalized)) return null
  const skill = normalized.match(/^\.agents\/skills\/([^/]+)\//)
  if (skill) return MARKER_SKILLS.has(skill[1]) ? 'marker' : 'managed'
  if (isManagedContentPath(normalized)) return 'managed'
  if (GENERATABLE_PATHS.has(normalized)) return 'generatable'
  return null
}

/**
 * Copy content/ directory to destination.
 * Excludes:
 *   - .agents/skills and .opencode/skills (handled separately)
 *   - .bootstrap (internal tooling)
 *   - node_modules
 *   - DESIGN.md and ARCHITECTURE.md if ctx says they already exist (preserve user's files)
 * @param {string} contentDir - absolute path to content/
 * @param {string} destDir - absolute path to destination (project root)
 * @param {'azure'|'github'} platform
 * @param {{ onboarding?: boolean, updateMode?: boolean, forceOverwrite?: boolean }} ctx
 */
export async function copyContent(contentDir, destDir, platform, ctx = {}) {
  const manifest = ctx.updateMode ? await readUpdateManifest(destDir) : null
  await fse.copy(contentDir, destDir, {
    overwrite: ctx.updateMode || ctx.forceOverwrite || false,
    filter: async (src) => {
      const rel = path.relative(contentDir, src)
      const parts = rel.split(path.sep)
      if (parts.some(part => ALWAYS_EXCLUDE.includes(part))) return false
      if (isTemplateTest(rel)) return false
      if (!forEngines(rel, ctx.engines)) return false
      if (!ctx.onboarding && ONBOARDING_COMMANDS.has(rel.split(path.sep).join('/'))) return false
      // User-owned config files are never overwritten, even with forceOverwrite.
      // The update command calls writeModelsToConfigs separately to set the
      // model field in opencode.jsonc without destroying user additions.
      if (NEVER_OVERWRITE.includes(rel)) return false
      if (!ctx.updateMode) return true

      const stat = await fse.stat(src)
      if (stat.isDirectory()) return true
      if (!isManagedContentPath(rel)) {
        return !(await fse.pathExists(path.join(destDir, rel)))
      }
      return canUpdateManagedFile(rel, destDir, manifest)
    },
  })
}

export async function recordManagedContent(contentDir, destDir, { updateMode = false } = {}) {
  const manifest = await readUpdateManifest(destDir)

  async function walk(directory) {
    for (const entry of await fse.readdir(directory, { withFileTypes: true })) {
      const sourcePath = path.join(directory, entry.name)
      const relativePath = path.relative(contentDir, sourcePath)
      if (entry.isDirectory()) {
        await walk(sourcePath)
        continue
      }
      if (isTemplateTest(relativePath)) continue
      if (!isManagedContentPath(relativePath)) continue

      const destinationPath = path.join(destDir, relativePath)
      if (!await fse.pathExists(destinationPath)) continue
      const manifestPath = relativePath.split(path.sep).join('/')
      const current = await hashComparableFile(destinationPath) === await hashComparableFile(sourcePath)
      if (!updateMode || current || await matchesRecorded(manifest.files?.[manifestPath], destinationPath)) {
        await recordManagedFile(manifest, relativePath, sourcePath)
      }
    }
  }

  await walk(contentDir)
  await writeUpdateManifest(manifest, destDir)
}

/**
 * What `update` would do to the managed content (commands, plugins), without writing:
 * the same rules as copyContent and recordManagedContent, reported instead of applied (KIT-09).
 */
export async function checkManagedContent(contentDir, destDir, retired = RETIRED_PATHS, { onboarding = false, engines } = {}) {
  const manifest = await readUpdateManifest(destDir)
  const behind = []
  const kept = []

  async function walk(directory) {
    for (const entry of await fse.readdir(directory, { withFileTypes: true })) {
      const sourcePath = path.join(directory, entry.name)
      const relativePath = path.relative(contentDir, sourcePath)
      if (entry.isDirectory()) {
        if (!ALWAYS_EXCLUDE.includes(entry.name)) await walk(sourcePath)
        continue
      }
      if (isTemplateTest(relativePath) || !isManagedContentPath(relativePath) || !forEngines(relativePath, engines)) continue
      const key = relativePath.split(path.sep).join('/')
      if (!onboarding && ONBOARDING_COMMANDS.has(key)) continue
      const destinationPath = path.join(destDir, relativePath)
      if (!await fse.pathExists(destinationPath)) { behind.push({ path: key, why: 'missing' }); continue }
      if (await hashComparableFile(destinationPath) === await hashComparableFile(sourcePath)) continue
      const recorded = manifest.files?.[key]
      if (await matchesRecorded(recorded, destinationPath)) behind.push({ path: key, why: 'outdated' })
      else kept.push({ path: key, why: recorded ? 'changed' : 'no-record' })
    }
  }

  await walk(contentDir)
  for (const item of await retiredPathStates(destDir, manifest, retired)) {
    if (item.removable) behind.push({ path: item.path, why: 'retired' })
    else kept.push({ path: item.path, why: item.why })
  }
  return { behind, kept }
}

async function filesUnder(destDir, relativePath) {
  const full = path.join(destDir, relativePath)
  if (!(await fse.stat(full)).isDirectory()) return [relativePath]
  const files = []
  for (const entry of await fse.readdir(full)) files.push(...await filesUnder(destDir, `${relativePath}/${entry}`))
  return files
}

/**
 * Each retired path still present, and whether every file under it is one the kit recorded
 * and nobody has edited since. Only then is it the kit's to remove (feature 009 FR-031).
 */
async function retiredPathStates(destDir, manifest, retired = RETIRED_PATHS) {
  const states = []
  for (const relativePath of retired) {
    if (!await fse.pathExists(path.join(destDir, relativePath))) continue
    const files = await filesUnder(destDir, relativePath)
    if (REPOSITORY_OWNED_WHEN_UNRECORDED.includes(relativePath) && !files.some(file => manifest.files?.[file])) continue
    let why = null
    for (const file of files) {
      if (await matchesRecorded(manifest.files?.[file], path.join(destDir, file))) continue
      why = manifest.files?.[file] ? 'changed' : 'no-record'
      if (why === 'changed') break
    }
    states.push({ path: relativePath, files, removable: why === null, why })
  }
  return states
}

/**
 * Removes what the kit shipped and no longer ships, when unedited, and drops its records.
 * A retired skill left behind keeps being offered to agents after its procedure has gone.
 */
export async function removeRetiredPaths(destDir, retired = RETIRED_PATHS) {
  const manifest = await readUpdateManifest(destDir)
  const removed = []
  const preserved = []
  for (const item of await retiredPathStates(destDir, manifest, retired)) {
    if (!item.removable) { preserved.push({ path: item.path, why: item.why }); continue }
    await fse.remove(path.join(destDir, item.path))
    for (const file of item.files) {
      delete manifest.files[file]
      if (manifest.sources) delete manifest.sources[file]
    }
    removed.push(item.path)
  }
  if (removed.length > 0) await writeUpdateManifest(manifest, destDir)
  return { removed, preserved }
}
