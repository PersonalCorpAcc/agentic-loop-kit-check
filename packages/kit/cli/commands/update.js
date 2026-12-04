import chalk from 'chalk'
import { execa } from 'execa'
import fse from 'fs-extra'
import path from 'node:path'
import { fileURLToPath } from 'url'
import { readKitConfig } from './shared.js'
import { moveToKitNames } from '../lib/migrate.js'
import { copyContentStep } from '../steps/copy/index.js'
import { writeModelsToConfigs } from '../steps/models/write.js'
import { patchGuardrails } from '../steps/tools/patch-guardrails.js'
import { reconcileTools } from '../steps/tools/detect.js'
import { writeKitConfig } from '../steps/metadata/index.js'
import { reportStrict } from '../steps/config/strict.js'
import { checkManagedContent } from '../lib/copy.js'
import { checkSkills } from '../steps/copy/skills.js'
import { info } from '../lib/exec.js'
import { exit } from '../lib/process.js'

const SIMPLE_ENGLISH_ENTRY = {
  source: 'AminBlg/SimpleEnglish',
  sourceType: 'github',
  skillPath: 'skills/simple-english/SKILL.md',
}

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const CONTENT_DIR = path.resolve(__dirname, '../../payload')
const platformsPreset = await fse.readJson(path.resolve(__dirname, '../presets/platforms.json'))
const VALID_PLATFORMS = new Set(platformsPreset.map(p => p.value))

function resolvePlatform(value, fallback = 'github') {
  return VALID_PLATFORMS.has(value) ? value : fallback
}

/**
 * `update --check [--json]`: what update would refresh and what it would keep, writing
 * nothing. Exits 1 when the project differs from the kit either way, so CI can say a
 * consumer is behind (feature 007 KIT-09).
 */
export async function checkUpdate({ json = false, cwd, onboarding = false, engines } = {}) {
  const skills = await checkSkills(cwd, { onboarding })
  const content = await checkManagedContent(CONTENT_DIR, cwd, undefined, { onboarding, engines })
  const behind = [...content.behind, ...skills.behind]
  const kept = [...content.kept, ...skills.kept]
  if (json) {
    console.log(JSON.stringify({ behind, kept }, null, 2))
  } else {
    for (const item of behind) console.log(`behind  ${item.path} (${item.why})`)
    for (const item of kept) console.log(`kept    ${item.path} (${item.why === 'changed' ? 'changed in this project' : 'no record of what the kit wrote'})`)
    console.log(behind.length + kept.length === 0
      ? chalk.green('Up to date with this kit.')
      : `${behind.length} path(s) update would refresh, ${kept.length} it would keep. Run update to refresh; delete a kept path first to take the kit's version.`)
  }
  return behind.length + kept.length === 0 ? 0 : 1
}

export async function runUpdate({ check = false, json = false, cwd = process.cwd() } = {}) {
  // An install from before 01/12/2026 is moved to the kit's names first (deep review R1).
  if (!check) for (const line of await moveToKitNames(cwd)) info(`Moved ${line}`)
  const saved = await readKitConfig(cwd)
  if (!saved?.platform) {
    console.log(chalk.red('No kit config found. Run the wizard first.'))
    exit(1)
    return
  }

  const backlogPlatform = resolvePlatform(saved.platform.backlog)
  const repoPlatform = resolvePlatform(saved.platform.repo)

  if (check) {
    exit(await checkUpdate({ json, cwd, onboarding: saved.onboarding === true, engines: saved.engines }))
    return
  }

  const ctx = {
    sourceMode: saved.source?.mode ?? 'current',
    sourceRoots: Array.isArray(saved.source?.roots) ? saved.source.roots : [],
    maxConcurrentAgents: saved.agents?.maxConcurrent ?? 3,
    installScope: 'local',
    skipSkills: false,
    updateMode: true,
    onboarding: saved.onboarding === true,
    engines: saved.engines,
    cwd,
  }

  console.log()
  console.log(chalk.bold('Updating project from saved config'))
  console.log(chalk.dim(`  backlog: ${backlogPlatform}  repo: ${repoPlatform}  agents: ${ctx.maxConcurrentAgents}`))
  console.log()

  await copyContentStep({ backlogPlatform, repoPlatform }, ctx)

  if (saved.models) {
    await writeModelsToConfigs({ buildModel: saved.models.build, cwd })
  }

  // Reconcile against what is actually installed before patching guardrails.
  // The saved flags drift: a project can be running the codegraph and
  // agentmemory MCP servers with kit.json still recording them as false,
  // and patchGuardrails would then empty those marker sections and strip the
  // guidance for tools the project genuinely uses.
  const tools = reconcileTools(saved.tools ?? {}, cwd)
  const gained = Object.keys(tools).filter(k => tools[k] && !saved.tools?.[k])
  if (gained.length > 0) {
    info(`Detected installed tools missing from kit.json: ${gained.join(', ')}`)
  }

  await migrateCavemanSkill(tools, cwd)
  await patchGuardrails({
    rtk: !!tools.rtk,
    simpleEnglish: !!(tools.simpleEnglish || tools.caveman),
    codegraph: !!tools.codegraph,
    memory: !!tools.memory,
    humanizer: !!tools.humanizer,
  }, { cwd })

  await writeKitConfig({
    ...ctx,
    backlogPlatform,
    repoPlatform,
    maxConcurrentAgents: ctx.maxConcurrentAgents,
    planModel: saved.models?.plan ?? null,
    buildModel: saved.models?.build ?? null,
    fastModel: saved.models?.fast ?? null,
    optionalTools: tools,
  })

  await reportStrict(cwd)

  console.log()
  console.log(chalk.bold.green('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━'))
  console.log(chalk.bold.green('  Update complete!'))
  console.log(chalk.bold.green('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━'))
  console.log()
}

async function migrateCavemanSkill(tools, cwd) {
  if (!tools.caveman || tools.simpleEnglish) return

  const lockPath = path.join(cwd, 'skills-lock.json')
  const lock = await fse.readJson(lockPath).catch(() => ({ version: 1, skills: {} }))
  lock.skills ??= {}
  delete lock.skills.caveman
  lock.skills['simple-english'] = SIMPLE_ENGLISH_ENTRY
  await fse.writeJson(lockPath, lock, { spaces: 2 })
  await fse.remove(path.join(cwd, '.agents', 'skills', 'caveman'))

  const result = await execa('npx', ['skills', 'experimental_install', '--yes'], {
    cwd,
    reject: false,
    stdio: 'pipe',
    timeout: 600000,
  })
  if (result.exitCode !== 0) {
    console.log(chalk.yellow('Simple English was added to skills-lock.json but could not be installed. Run npx skills experimental_install --yes.'))
  }
}
