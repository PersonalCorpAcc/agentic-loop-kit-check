// Feature 004 FR-026: a test searches the installed tree of a fresh install for the vendor
// prefix and finds nothing (feature 007 T213, 03 G7). The source-tree scan in
// test/payload/capabilities.test.js stays; this one also covers what the installer generates
// (the engine adapters, the fullstack engineer, the merged ignore file, the manifest).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('../../lib/exec.js')

import { copyContentStep } from './index.js'

const PREFIX = /(?<![\w-])(?:pc|PC)-[\w*-]*/g

function installedFiles(dir, rel = '') {
  const files = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const relative = rel ? `${rel}/${entry.name}` : entry.name
    if (entry.isDirectory()) files.push(...installedFiles(path.join(dir, entry.name), relative))
    else files.push(relative)
  }
  return files
}

function prefixHits(root) {
  const hits = []
  for (const file of installedFiles(root)) {
    for (const m of file.matchAll(PREFIX)) hits.push(`name ${file}: ${m[0]}`)
    for (const m of fs.readFileSync(path.join(root, file), 'utf-8').matchAll(PREFIX)) hits.push(`${file}: ${m[0]}`)
  }
  return hits
}

describe('a fresh install (FR-026)', () => {
  let project
  beforeEach(() => {
    project = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-fresh-install-'))
  })
  afterEach(() => {
    fs.rmSync(project, { recursive: true, force: true })
  })

  it('carries the vendor prefix in no file name and no file, generated files included', async () => {
    await copyContentStep({ backlogPlatform: 'github', repoPlatform: 'github' }, {
      cwd: project,
      engines: ['opencode', 'claude'],
      onboarding: true,
      forceOverwrite: true,
    })
    const files = installedFiles(project)
    // The generated files are there to be searched.
    expect(files).toEqual(expect.arrayContaining([
      '.agents/kit-managed.json',
      '.claude/skills/plan-run/SKILL.md',
      '.opencode/commands/plan-run.md',
      '.opencode/agents/fullstack-engineer.md',
      '.opencode/.gitignore',
    ]))
    expect(prefixHits(project)).toEqual([])
  })

  it('would find a prefix the installer wrote', async () => {
    await copyContentStep({ backlogPlatform: 'none', repoPlatform: 'none' }, { cwd: project, engines: ['claude'] })
    fs.writeFileSync(path.join(project, '.claude', 'skills', 'plan-run', 'SKILL.md'), 'Load the pc-plan-run skill.\n')
    fs.writeFileSync(path.join(project, 'PC-notes.md'), 'nothing\n')
    expect(prefixHits(project).sort()).toEqual([
      '.claude/skills/plan-run/SKILL.md: pc-plan-run',
      'name PC-notes.md: PC-notes',
    ])
  })
})
