import fse from 'fs-extra'
import path from 'path'
import { fileURLToPath } from 'url'
import { success } from '../../lib/exec.js'
import { PLATFORM_MARKERS, replaceBlock } from '../../lib/markers.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const _archive = {
  azure: await fse.readFile(path.resolve(__dirname, '../../fragments/archive/az.md'), 'utf-8'),
  github: await fse.readFile(path.resolve(__dirname, '../../fragments/archive/gh.md'), 'utf-8'),
  gitlab: await fse.readFile(path.resolve(__dirname, '../../fragments/archive/gl.md'), 'utf-8'),
  none: await fse.readFile(path.resolve(__dirname, '../../fragments/archive/none.md'), 'utf-8'),
}

// The slot x forge matrix, exported so the parity test iterates exactly what
// is patched (feature 004, FR-032).
export const FRAGMENT_SLOTS = {
  archive: _archive,
}

// relativePath is POSIX-style relative to the project root; commands live in
// .agents/commands/, skill-backed procedures (plan-archive) in
// .agents/skills/<name>/SKILL.md.
function patchFile(relativePath, startMarker, endMarker, content, platform, cwd) {
  const targetPath = path.join(cwd, ...relativePath.split('/'))
  if (!fse.pathExistsSync(targetPath)) return

  let fileContent = fse.readFileSync(targetPath, 'utf-8')
  if (!fileContent.includes(startMarker) || !fileContent.includes(endMarker)) return

  // replaceBlock uses a replacer function: the injected fragments contain shell quoting
  // like $'...', which a replacement string expands as "everything after the match".
  fileContent = replaceBlock(fileContent, startMarker, endMarker, content)
  fse.writeFileSync(targetPath, `${fileContent.replace(/\s*$/, '')}\n`, 'utf-8')
  success(`${relativePath} content injected for platform: ${platform}`)
}

export async function patchArchiveCommand(platform, cwd) {
  const repoPlatform = typeof platform === 'object' ? (platform.repoPlatform ?? platform.backlogPlatform ?? 'github') : platform
  const replacement = _archive[repoPlatform]
  if (!replacement) return
  patchFile('.agents/skills/plan-archive/SKILL.md', PLATFORM_MARKERS.ARCHIVE.start, PLATFORM_MARKERS.ARCHIVE.end, replacement, repoPlatform, cwd)
}
