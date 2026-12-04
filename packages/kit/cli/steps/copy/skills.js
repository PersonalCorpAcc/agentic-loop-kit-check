import fse from 'fs-extra'
import path from 'path'
import { fileURLToPath } from 'url'
import { info, success } from '../../lib/exec.js'
import { MARKER_SKILLS, ONBOARDING_SKILLS } from '../../lib/paths.js'
import { canUpdateManagedFile, hashComparableFile, matchesRecorded, readUpdateManifest, recordManagedFile, writeUpdateManifest } from '../../lib/update-manifest.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const CONTENT_SKILLS_DIR = path.resolve(__dirname, '../../../payload/.agents/skills')
const CONTENT_SKILLS_LOCK = path.resolve(__dirname, '../../../payload/skills-lock.json')

// The onboarding set drafts a repository's own documents and is installed only when the project
// asked for it (feature 009 FR-040); every other shipped skill is the factory's process.
function shouldInstallSkill(skill, { onboarding = false } = {}) {
  return onboarding || !ONBOARDING_SKILLS.includes(skill)
}

export { MARKER_SKILLS }

async function listFiles(dir, relativeRoot) {
  const files = []
  for (const entry of await fse.readdir(dir, { withFileTypes: true })) {
    const relativePath = path.join(relativeRoot, entry.name)
    if (entry.isDirectory()) files.push(...await listFiles(path.join(dir, entry.name), relativePath))
    else files.push(relativePath)
  }
  return files
}

// 'unchanged' when every shipped file is absent or still has its recorded hash,
// 'no-record' when one was installed before hashes were recorded, else 'changed'.
async function markerSkillState(src, destName, cwd, manifest) {
  let state = 'unchanged'
  for (const relativePath of await listFiles(src, path.join('.agents', 'skills', destName))) {
    if (await canUpdateManagedFile(relativePath, cwd, manifest)) continue
    if (!manifest.files[relativePath.replace(/\\/g, '/')]) state = 'no-record'
    else return 'changed'
  }
  return state
}

/**
 * Records the installed (patched) hash of every file of the named skills, and in
 * `sources` the hash of the shipped file it came from, so `update --check` can tell
 * a skill that is behind the kit from one that is only patched (KIT-09).
 */
export async function recordInstalledSkills(names, cwd) {
  if (names.length === 0) return
  const manifest = await readUpdateManifest(cwd)
  manifest.sources ??= {}
  for (const name of names) {
    const dir = path.join(cwd, '.agents', 'skills', name)
    if (!await fse.pathExists(dir)) continue
    for (const relativePath of await listFiles(dir, path.join('.agents', 'skills', name))) {
      await recordManagedFile(manifest, relativePath, path.join(cwd, relativePath))
      const source = path.join(CONTENT_SKILLS_DIR, path.relative(path.join('.agents', 'skills'), relativePath))
      if (await fse.pathExists(source)) manifest.sources[relativePath.replace(/\\/g, '/')] = await hashComparableFile(source)
    }
  }
  await writeUpdateManifest(manifest, cwd)
}

/**
 * What `update` would do to the shipped skills, without writing: `behind` lists the
 * paths it would refresh or add, `kept` those it would leave because the project
 * changed them or nothing records what the kit wrote (KIT-09).
 */
export async function checkSkills(cwd, { onboarding = false } = {}) {
  const manifest = await readUpdateManifest(cwd)
  const sources = manifest.sources ?? {}
  const behind = []
  const kept = []
  for (const skill of await fse.readdir(CONTENT_SKILLS_DIR)) {
    const src = path.join(CONTENT_SKILLS_DIR, skill)
    if (!(await fse.stat(src)).isDirectory()) continue
    if (!shouldInstallSkill(skill, { onboarding })) continue
    const destName = skill
    const marker = MARKER_SKILLS.has(destName)
    for (const relativePath of await listFiles(src, path.join('.agents', 'skills', destName))) {
      const key = relativePath.replace(/\\/g, '/')
      const destination = path.join(cwd, relativePath)
      if (!await fse.pathExists(destination)) { behind.push({ path: key, why: 'missing' }); continue }
      const shippedPath = path.join(src, path.relative(path.join('.agents', 'skills', destName), relativePath))
      // A plain skill identical to the shipped file is current whatever the manifest says.
      if (!marker && await hashComparableFile(destination) === await hashComparableFile(shippedPath)) continue
      const recorded = manifest.files[key]
      if (!recorded) { kept.push({ path: key, why: 'no-record' }); continue }
      if (!await matchesRecorded(recorded, destination)) { kept.push({ path: key, why: 'changed' }); continue }
      if (!await matchesRecorded(marker ? sources[key] : recorded, shippedPath)) behind.push({ path: key, why: 'outdated' })
    }
  }
  return { behind, kept }
}

async function copySkillFile(sourcePath, destinationPath) {
  await fse.ensureDir(path.dirname(destinationPath))
  await fse.copyFile(sourcePath, destinationPath)
}

async function syncSkillFiles(src, dest, relativeRoot, cwd, manifest) {
  for (const entry of await fse.readdir(src, { withFileTypes: true })) {
    const sourcePath = path.join(src, entry.name)
    const destinationPath = path.join(dest, entry.name)
    const relativePath = path.join(relativeRoot, entry.name)
    if (entry.isDirectory()) {
      await syncSkillFiles(sourcePath, destinationPath, relativePath, cwd, manifest)
      continue
    }
    if (!await fse.pathExists(destinationPath) || await canUpdateManagedFile(relativePath, cwd, manifest)) {
      await copySkillFile(sourcePath, destinationPath)
      await recordManagedFile(manifest, relativePath, sourcePath)
      success(`Updated skill: ${relativePath}`)
    } else {
      info(`Preserving modified skill file: ${relativePath}`)
    }
  }
}

async function recordSkillSourceFiles(src, relativeRoot, manifest) {
  for (const entry of await fse.readdir(src, { withFileTypes: true })) {
    const sourcePath = path.join(src, entry.name)
    const relativePath = path.join(relativeRoot, entry.name)
    if (entry.isDirectory()) {
      await recordSkillSourceFiles(sourcePath, relativePath, manifest)
    } else {
      await recordManagedFile(manifest, relativePath, sourcePath)
    }
  }
}

async function installShippedSkills({ forceOverwrite = false, updateMode = false, onboarding = false, cwd } = {}) {
  const destSkillsDir = path.join(cwd, '.agents', 'skills')
  await fse.ensureDir(destSkillsDir)
  const manifest = await readUpdateManifest(cwd)
  const written = []
  const preserved = []

  // Only the skills the kit ships may be removed during forceOverwrite: anything else under
  // .agents/skills is the project's, generated guardrails and third-party skills included.
  const contentSkills = await fse.readdir(CONTENT_SKILLS_DIR)
  const shippedNames = new Set()
  for (const skill of contentSkills) {
    const stat = await fse.stat(path.join(CONTENT_SKILLS_DIR, skill)).catch(() => null)
    if (stat?.isDirectory()) shippedNames.add(skill)
  }

  if (forceOverwrite && !updateMode) {
    for (const entry of await fse.readdir(destSkillsDir)) {
      if (!shippedNames.has(entry)) continue
      await fse.remove(path.join(destSkillsDir, entry))
      info(`Removing shipped skill: ${entry}`)
    }
  }

  const skills = contentSkills
  for (const skill of skills) {
    const src = path.join(CONTENT_SKILLS_DIR, skill)
    const destName = skill
    const dest = path.join(destSkillsDir, destName)
    const stat = await fse.stat(src)
    if (!stat.isDirectory()) continue
    if (!shouldInstallSkill(skill, { onboarding })) continue
    if (updateMode) {
      if (!await fse.pathExists(dest)) {
        await syncSkillFiles(src, dest, path.join('.agents', 'skills', destName), cwd, manifest)
        if (MARKER_SKILLS.has(destName)) written.push(destName)
      } else if (MARKER_SKILLS.has(destName)) {
        const state = await markerSkillState(src, destName, cwd, manifest)
        if (state === 'unchanged') {
          await fse.copy(src, dest, { overwrite: true })
          written.push(destName)
          success(`Refreshed skill: ${destName}`)
        } else {
          preserved.push({ name: destName, reason: state })
          info(`Preserving skill: ${destName} (${state === 'changed' ? 'changed in this project' : 'installed before the kit recorded what it wrote'})`)
        }
      } else {
        await syncSkillFiles(src, dest, path.join('.agents', 'skills', destName), cwd, manifest)
      }
      continue
    }
    if (await fse.pathExists(dest) && !forceOverwrite) {
      info(`${destName} already exists, skipping`)
      continue
    }
    await fse.copy(src, dest, { overwrite: true })
    if (MARKER_SKILLS.has(destName)) written.push(destName)
    if (!MARKER_SKILLS.has(destName)) {
      await recordSkillSourceFiles(src, path.join('.agents', 'skills', destName), manifest)
    }
    success(`${forceOverwrite ? 'Updated' : 'Installed'} skill: ${destName}`)
  }

  await writeUpdateManifest(manifest, cwd)
  return { written, preserved }
}

/**
 * Installs the shipped skills. Returns the marker skills written this run, whose
 * patched hashes the caller records once patching is done, and those kept back.
 */
export async function installSkills(opts = {}) {
  info('Installing built-in skills...')
  const result = await installShippedSkills(opts)
  console.log()

  if (await fse.pathExists(CONTENT_SKILLS_LOCK)) {
    const destLock = path.join(opts.cwd, 'skills-lock.json')
    if (await fse.pathExists(destLock) && (opts.updateMode || !opts.forceOverwrite)) {
      info('skills-lock.json already exists, skipping')
    } else {
      await fse.copy(CONTENT_SKILLS_LOCK, destLock, { overwrite: true })
      success(`${opts.forceOverwrite ? 'Updated' : 'Installed'} skills-lock.json`)
    }
  }

  // npx skills experimental_install is now called once at the end of the
  // optimization step, after the user has selected which tools to enable.
  // This avoids multiple npx skills add calls during onboarding.
  return result
}
