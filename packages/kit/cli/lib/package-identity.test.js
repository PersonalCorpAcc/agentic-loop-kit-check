import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { npxCommand, packageName } from './package-identity.js'

const kitRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const manifest = JSON.parse(readFileSync(path.join(kitRoot, 'package.json'), 'utf8'))

// Feature 005, FR-012: the kit names itself from its manifest.
describe('the kit package name', () => {
  it('comes from the manifest', () => {
    expect(packageName).toBe(manifest.name)
  })

  it('is what the help text tells a person to run', () => {
    const run = spawnSync(process.execPath, [path.join(kitRoot, 'cli/index.js'), '--help'], { encoding: 'utf8' })
    expect(run.status).toBe(0)
    expect(run.stdout).toContain(npxCommand())
  })

  it('is not hard-coded in any file the kit installs into a consumer', () => {
    const harness = path.join(kitRoot, 'payload')
    const offenders = []
    for (const entry of readdirSync(harness, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue
      const full = path.join(entry.parentPath, entry.name)
      if (full.split(path.sep).includes('node_modules')) continue
      if (readFileSync(full, 'utf8').includes(packageName)) offenders.push(path.relative(kitRoot, full))
    }
    expect(offenders).toEqual([])
  })
})
