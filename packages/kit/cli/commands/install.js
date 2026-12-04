import chalk from 'chalk'
import { copyContentStep } from '../steps/copy/index.js'
import { writeKitConfig } from '../steps/metadata/index.js'
import { ENGINE_IDS } from '../lib/paths.js'
import { exit } from '../lib/process.js'

const PLATFORMS = new Set(['github', 'azure', 'gitlab'])

/**
 * `install --yes [--engine <id>]... [--platform <name>]`, parsed; an error says what. No engine
 * installs the canonical files only (.agents/, openspec/), which every engine the loop runs reads
 * by path, for an engine the kit writes no adapter for (copilot, codex, gemini).
 */
export function parseInstallArgs(args) {
  if (!args.includes('--yes')) return { error: 'install runs without questions only with --yes; run the kit with no arguments for the wizard.' }
  const engines = []
  let platform = 'github'
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '--engine') {
      const value = args[index + 1]
      if (!ENGINE_IDS.includes(value)) return { error: `--engine must be one of: ${ENGINE_IDS.join(', ')}.` }
      if (!engines.includes(value)) engines.push(value)
      index += 1
    } else if (args[index] === '--platform') {
      const value = args[index + 1]
      if (!PLATFORMS.has(value)) return { error: `--platform must be one of: ${[...PLATFORMS].join(', ')}.` }
      platform = value
      index += 1
    }
  }
  return { engines, platform }
}

/**
 * The kit's first install with no questions (deep review D6, 01/12/2026): the evals' repositories
 * and the served repositories wrote the kit's files by hand because the wizard asks and `update`
 * needs a saved config, so the pilot gate measured a kit no real repository had. This writes what
 * the wizard writes with its defaults -- the current folder, three concurrent agents, local tools,
 * no models and no optional tools -- for the engines named, and saves the config `update` reads.
 */
export async function runInstall(args, { cwd = process.cwd() } = {}) {
  const parsed = parseInstallArgs(args)
  if (parsed.error) {
    console.log(chalk.red(parsed.error))
    exit(2)
    return
  }
  const { engines, platform } = parsed
  const ctx = {
    sourceMode: 'current',
    sourceRoots: [],
    maxConcurrentAgents: 3,
    installScope: 'local',
    forceOverwrite: true,
    onboarding: false,
    engines,
    cwd,
  }
  await copyContentStep({ backlogPlatform: platform, repoPlatform: platform }, ctx)
  await writeKitConfig({
    ...ctx,
    backlogPlatform: platform,
    repoPlatform: platform,
    additionalSkillsProvider: 'npx-skills',
    optionalTools: {},
  })
  console.log(chalk.green(`Installed the kit${engines.length > 0 ? ` for ${engines.join(', ')}` : ', canonical files only'} (${platform}).`))
}
