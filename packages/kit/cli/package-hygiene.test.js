// The kit is a package inside the factory's repository, not a repository of its own
// (feature 007 KIT-12): GitHub never runs a workflow under packages/kit/.github, and the
// docs site is not a deliverable, so installing the kit must not install the site's
// dependencies (Next, sharp) either.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

describe('kit package hygiene (KIT-12)', () => {
  it('ships no GitHub workflow that could never run', () => {
    expect(fs.existsSync(path.join(KIT, '.github', 'workflows'))).toBe(false)
  })

  it('has no docs site, nor one in its workspace or lockfile', () => {
    expect(fs.existsSync(path.join(KIT, 'docs'))).toBe(false)
    // One workspace at the repository root since deep review R6 (02/12/2026): the kit has no
    // workspace or lockfile of its own, and the root's names no docs site under the kit.
    expect(fs.existsSync(path.join(KIT, 'pnpm-workspace.yaml'))).toBe(false)
    expect(fs.readFileSync(path.join(KIT, '..', '..', 'pnpm-workspace.yaml'), 'utf-8')).not.toMatch(/packages\/kit\/docs/)
    expect(fs.readFileSync(path.join(KIT, '..', '..', 'pnpm-lock.yaml'), 'utf-8')).not.toMatch(/^ {2}packages\/kit\/docs:$/m)
  })
})
