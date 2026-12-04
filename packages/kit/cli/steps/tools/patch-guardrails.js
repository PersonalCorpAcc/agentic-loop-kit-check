import fse from 'fs-extra'
import path from 'path'
import { fileURLToPath } from 'url'
import { info, success } from '../../lib/exec.js'
import { GUARDRAILS_MARKERS, guardrailsMarker, optimisationMarker, replaceBlock } from '../../lib/markers.js'
import { canUpdateManagedFile, readUpdateManifest, recordManagedFile, writeUpdateManifest } from '../../lib/update-manifest.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const GUARDRAILS_FRAGMENT_DIR = path.resolve(__dirname, '../../fragments/guardrails')

const MARKER_SECTIONS = {
  rtk: 'RTK',
  codegraph: 'CODEGRAPH',
  memory: 'MEMORY',
  simpleEnglish: 'SIMPLE-ENGLISH',
  humanizer: 'HUMANIZER',
}

const OPTIONAL_TOOL_GUIDANCE = {
  codegraph: 'Use `codegraph_explore` to refine relevant symbols and file-disjointness for the current wave.',
  memory: 'Agentmemory carries context across sessions and agents: before exploring an unfamiliar area, call `memory_smart_search` with the key concepts of the task (components, error text) and reuse what it returns; when the work completes, call `memory_save` for durable non-obvious learnings (architecture constraints, root causes and fixes, decisions and why). Never store secrets.',
}

async function patchOptionalToolGuidance(destSkillsDir, selections) {
  const files = []

  async function collect(dir) {
    for (const entry of await fse.readdir(dir, { withFileTypes: true })) {
      const entryPath = path.join(dir, entry.name)
      if (entry.isDirectory()) await collect(entryPath)
      else if (entry.name.endsWith('.md')) files.push(entryPath)
    }
  }

  if (!await fse.pathExists(destSkillsDir)) return 0
  await collect(destSkillsDir)

  let patched = 0
  for (const filePath of files) {
    let content = await fse.readFile(filePath, 'utf-8')
    const original = content
    for (const [key, guidance] of Object.entries(OPTIONAL_TOOL_GUIDANCE)) {
      const suffix = key.toUpperCase()
      content = replaceBlock(
        content,
        optimisationMarker(suffix, 'START'),
        optimisationMarker(suffix, 'END'),
        selections[key] ? guidance : '',
      )
    }
    if (content !== original) {
      await fse.writeFile(filePath, `${content.replace(/\s*$/, '')}\n`, 'utf-8')
      patched++
    }
  }
  return patched
}

export async function patchGuardrails(selections = {}, { cwd } = {}) {
  const destSkillsDir = path.join(cwd, '.agents', 'skills')
  const guardrailsPath = path.join(destSkillsDir, 'guardrails-generic', 'SKILL.md')
  let patchedCount = 0

  if (await fse.pathExists(guardrailsPath)) {
    // Still the kit's own copy? Then the patched result is recorded too, so the next
    // update can tell it apart from a project's own edits (KIT-03).
    const manifest = await readUpdateManifest(cwd)
    const relativePath = path.join('.agents', 'skills', 'guardrails-generic', 'SKILL.md')
    const ours = await canUpdateManagedFile(relativePath, cwd, manifest)
    let content = await fse.readFile(guardrailsPath, 'utf-8')
    content = replaceBlock(
      content,
      GUARDRAILS_MARKERS.CAVEMAN.start,
      GUARDRAILS_MARKERS.CAVEMAN.end,
      '',
    ).replace(
      '<!-- KIT-GUARDRAILS-CAVEMAN-START -->\n\n<!-- KIT-GUARDRAILS-CAVEMAN-END -->',
      '<!-- KIT-GUARDRAILS-SIMPLE-ENGLISH-START -->\n<!-- KIT-GUARDRAILS-SIMPLE-ENGLISH-END -->',
    ).replace(
      '1. Load ALL skills listed under your own `## Abilities` now (Guardrails first, then the rest), by calling the `skill` tool once per `@skill-name`.',
      '1. The `system-reminders` plugin has already loaded the skills listed under your `## Abilities`, guardrails first.',
    )
    for (const [key, markerSuffix] of Object.entries(MARKER_SECTIONS)) {
      let sectionContent = ''
      if (selections[key]) {
        const presetName = key === 'simpleEnglish' ? 'simple-english' : key
        const presetPath = path.join(GUARDRAILS_FRAGMENT_DIR, `${presetName}.md`)
        if (await fse.pathExists(presetPath)) {
          sectionContent = (await fse.readFile(presetPath, 'utf-8')).trim()
        }
      }
      content = replaceBlock(
        content,
        guardrailsMarker(markerSuffix, 'START'),
        guardrailsMarker(markerSuffix, 'END'),
        sectionContent,
      )
      if (selections[key]) patchedCount++
    }
    await fse.writeFile(guardrailsPath, `${content.replace(/\s*$/, '')}\n`, 'utf-8')
    if (ours) {
      await recordManagedFile(manifest, relativePath, guardrailsPath)
      await writeUpdateManifest(manifest, cwd)
    }
  } else {
    info('guardrails-generic not found, skipping guardrails patching')
  }

  const optionalPatched = await patchOptionalToolGuidance(destSkillsDir, selections)
  success(`Guardrails patched: ${patchedCount} sections injected; ${optionalPatched} optional tool file(s) updated`)
  return { patched: true, count: patchedCount, optionalPatched }
}
