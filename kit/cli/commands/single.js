import fse from 'fs-extra'
import path from 'node:path'
import { fileURLToPath } from 'url'
import { copyContentStep } from '../steps/copy/index.js'
import { chooseModels } from '../steps/models/index.js'
import { initOpenspec } from '../steps/openspec/index.js'
import { tokenOptimizationStep } from '../steps/tools/index.js'
import { choosePlatform } from '../steps/platform/index.js'
import { writeKitConfig } from '../steps/metadata/index.js'
import { readKitConfig } from './shared.js'
import { runStrictConfig } from '../steps/config/strict.js'
import { exit } from '../lib/process.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const platformsPreset = await fse.readJson(path.resolve(__dirname, '../presets/platforms.json'))
// platforms.json is the single source of truth for valid platform values.
// Hardcoding a subset here silently rewrote jira/gitlab/browser projects to github.
const VALID_PLATFORMS = new Set(platformsPreset.map(p => p.value))

export function resolvePlatform(value, fallback = 'github') {
  return VALID_PLATFORMS.has(value) ? value : fallback
}

export async function runSingleCommand(command, { cwd = process.cwd(), argv = process.argv } = {}) {
  const saved = await readKitConfig(cwd)
  const ctx = {
    cwd,
    onboarding: saved?.onboarding === true,
    sourceMode: saved?.source?.mode ?? 'current',
    sourceRoots: Array.isArray(saved?.source?.roots) ? saved.source.roots : [],
    maxConcurrentAgents: saved?.agents?.maxConcurrent ?? 3,
  }
  const backlogPlatform = saved?.platform?.backlog
  const repoPlatform = saved?.platform?.repo
  const resolvedBacklog = resolvePlatform(backlogPlatform)
  const resolvedRepo = resolvePlatform(repoPlatform)

  const handlers = {
    platform: async () => {
      await choosePlatform()
    },
    copy: async () => {
      await copyContentStep({ backlogPlatform: resolvedBacklog, repoPlatform: resolvedRepo }, ctx)
    },
    // The optional onboarding set (feature 009 FR-040): installs the skills that draft the
    // repository's own documents and records the choice, so update keeps them current.
    onboard: async () => {
      await copyContentStep({ backlogPlatform: resolvedBacklog, repoPlatform: resolvedRepo }, { ...ctx, onboarding: true })
      await writeKitConfig({
        ...ctx,
        onboarding: true,
        backlogPlatform: resolvedBacklog,
        repoPlatform: resolvedRepo,
        maxConcurrentAgents: saved?.agents?.maxConcurrent ?? 3,
        planModel: saved?.models?.plan ?? null,
        buildModel: saved?.models?.build ?? null,
        fastModel: saved?.models?.fast ?? null,
        optionalTools: saved?.tools ?? null,
      })
    },
    openspec: async () => {
      await initOpenspec({ cwd })
    },
    models: async () => {
      await chooseModels({ cwd })
    },
    optimization: async () => {
      await tokenOptimizationStep({ ctx })
    },
    'strict-config': async () => {
      const code = await runStrictConfig({ check: argv.includes('--check'), cwd })
      if (code !== 0) exit(code)
    },
    metadata: async () => {
      await writeKitConfig({
        ...ctx,
        backlogPlatform: resolvedBacklog,
        repoPlatform: resolvedRepo,
        maxConcurrentAgents: saved?.agents?.maxConcurrent ?? 3,
        planModel: saved?.models?.plan ?? null,
        buildModel: saved?.models?.build ?? null,
        fastModel: saved?.models?.fast ?? null,
        optionalTools: saved?.tools ?? null,
      })
    },
  }

  const handler = handlers[command]
  if (!handler) return false
  await handler()
  return true
}
