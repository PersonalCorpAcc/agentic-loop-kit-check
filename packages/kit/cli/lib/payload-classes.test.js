// Feature 004 FR-029: every payload path is classified as managed, marker or generatable
// (feature 007 T213, 03 G10). The class was implicit in isManagedContentPath, so a new payload
// file was copied by whichever rule it happened to meet and no test noticed.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { classifyPayloadPath } from './copy.js'
import { GENERATABLE_PATHS, MARKER_SKILLS } from './paths.js'

const PAYLOAD = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../payload')

function payloadFiles(dir = PAYLOAD, rel = '') {
  const files = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue
    const relative = rel ? `${rel}/${entry.name}` : entry.name
    if (entry.isDirectory()) files.push(...payloadFiles(path.join(dir, entry.name), relative))
    else files.push(relative)
  }
  return files
}

describe('payload classification (FR-029)', () => {
  it('classifies every file the kit ships', () => {
    const unclassified = payloadFiles()
      .filter(file => !file.endsWith('.test.js'))
      .filter(file => classifyPayloadPath(file) === null)
    expect(unclassified).toEqual([])
  })

  it('uses all three classes, and each table names files that exist', () => {
    const classes = new Set(payloadFiles().map(classifyPayloadPath).filter(Boolean))
    expect([...classes].sort()).toEqual(['generatable', 'managed', 'marker'])
    for (const file of GENERATABLE_PATHS.keys()) expect(fs.existsSync(path.join(PAYLOAD, file)), file).toBe(true)
    for (const skill of MARKER_SKILLS) expect(fs.existsSync(path.join(PAYLOAD, '.agents', 'skills', skill, 'SKILL.md')), skill).toBe(true)
  })

  it('leaves a new, unlisted payload path unclassified, so the first test fails on it', () => {
    expect(classifyPayloadPath('.opencode/new-config.json')).toBeNull()
    expect(classifyPayloadPath('NEW.md')).toBeNull()
  })

  it('classifies by the same rules the copy step applies', () => {
    expect(classifyPayloadPath(path.join('.agents', 'commands', 'plan-run.md'))).toBe('managed')
    expect(classifyPayloadPath('.agents/skills/plan-run/SKILL.md')).toBe('managed')
    expect(classifyPayloadPath('.agents/skills/plan-archive/SKILL.md')).toBe('marker')
    expect(classifyPayloadPath('opencode.jsonc')).toBe('generatable')
    expect(classifyPayloadPath('.agents/scripts/diff-budget.test.js')).toBeNull()
  })
})
