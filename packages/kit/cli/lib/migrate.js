import fse from 'fs-extra'
import path from 'node:path'
import { RENAMED_FILES } from './paths.js'

/** The marker prefix an older kit wrote; KIT- since 01/12/2026. */
const FORMER_MARKER = '<!-- HARNESS-'
const MARKER = '<!-- KIT-'

async function textFilesUnder(directory) {
  if (!await fse.pathExists(directory)) return []
  const files = []
  for (const entry of await fse.readdir(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name)
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules') files.push(...await textFilesUnder(full))
    } else if (/\.(md|json|jsonc|js|mjs|tsx)$/.test(entry.name)) {
      files.push(full)
    }
  }
  return files
}

/**
 * Moves an install made before 01/12/2026 to the kit's names: harness*.json become kit*.json (the
 * project config and the manifest into .agents/), and HARNESS- markers become KIT- markers.
 * Every name moved with no alias (deep review R1), so a repository is moved once, by the first
 * `update` that meets it, and the kit reads only the new names after that. Returns what moved.
 */
export async function moveToKitNames(cwd) {
  const moved = []
  for (const [from, to] of RENAMED_FILES) {
    const source = path.join(cwd, from)
    const target = path.join(cwd, to)
    if (!await fse.pathExists(source) || await fse.pathExists(target)) continue
    await fse.ensureDir(path.dirname(target))
    await fse.move(source, target)
    moved.push(`${from} -> ${to}`)
  }
  const roots = ['.agents', '.opencode', 'opencode.jsonc'].map(name => path.join(cwd, name))
  for (const root of roots) {
    const files = (await fse.pathExists(root)) && (await fse.stat(root)).isFile() ? [root] : await textFilesUnder(root)
    for (const file of files) {
      const text = await fse.readFile(file, 'utf-8')
      if (!text.includes(FORMER_MARKER)) continue
      await fse.writeFile(file, text.replaceAll(FORMER_MARKER, MARKER), 'utf-8')
      moved.push(`markers in ${path.relative(cwd, file).split(path.sep).join('/')}`)
    }
  }
  return moved
}
