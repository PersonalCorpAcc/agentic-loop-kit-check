import crypto from 'node:crypto'
import fse from 'fs-extra'
import path from 'node:path'
import { stripMarkerBlocks } from './markers.js'
import { AGENTS_DIR, MANIFEST_FILE } from './paths.js'

const MANIFEST_RELATIVE_PATH = path.join(AGENTS_DIR, MANIFEST_FILE)

function normalizeRelativePath(relativePath) {
  // Backslashes explicitly, not path.sep: a manifest written on Windows is read on Linux too.
  return relativePath.replace(/\\/g, '/')
}

function hashContent(content) {
  return crypto.createHash('sha256').update(content).digest('hex')
}

export async function hashFile(filePath) {
  return hashContent(await fse.readFile(filePath))
}

/**
 * The hash `update` compares (feature 009 FR-030). Two differences are the kit's own doing,
 * not a project's edit, and a byte comparison read both as edits, so the file was kept for
 * ever: what the patchers and the project's slots put between a marker pair, and CRLF line
 * endings from a checkout on Windows.
 */
export async function hashComparableFile(filePath) {
  const text = (await fse.readFile(filePath, 'utf-8')).replace(/\r\n/g, '\n')
  return hashContent(stripMarkerBlocks(text))
}

/** Whether a recorded hash is this file's: comparable, or raw as manifests before FR-030 hold. */
export async function matchesRecorded(recorded, filePath) {
  if (!recorded) return false
  return recorded === await hashComparableFile(filePath) || recorded === await hashFile(filePath)
}

export async function readUpdateManifest(cwd) {
  const manifestPath = path.join(cwd, MANIFEST_RELATIVE_PATH)
  const manifest = await fse.readJson(manifestPath).catch(() => ({ version: 1, files: {} }))
  if (!manifest.files || typeof manifest.files !== 'object') manifest.files = {}
  return manifest
}

export async function writeUpdateManifest(manifest, cwd) {
  const manifestPath = path.join(cwd, MANIFEST_RELATIVE_PATH)
  await fse.ensureDir(path.dirname(manifestPath))
  await fse.writeJson(manifestPath, manifest, { spaces: 2 })
}

export async function canUpdateManagedFile(relativePath, cwd, manifest) {
  const destinationPath = path.join(cwd, relativePath)
  if (!await fse.pathExists(destinationPath)) return true
  const previousHash = manifest.files?.[normalizeRelativePath(relativePath)]
  // No record means the kit cannot know the file is its own, so it is never overwritten.
  if (!previousHash) return false
  return matchesRecorded(previousHash, destinationPath)
}

export async function recordManagedFile(manifest, relativePath, sourcePath) {
  const files = manifest.files
  files[normalizeRelativePath(relativePath)] = await hashComparableFile(sourcePath)
}

export function manifestPath() {
  return MANIFEST_RELATIVE_PATH
}
