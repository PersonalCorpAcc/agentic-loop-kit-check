import { select as wizardSelect } from '@inquirer/prompts'
import chalk from 'chalk'
import { ensureGitLongpaths } from './shared.js'
import { chooseSourceScope } from '../steps/source/index.js'
import { choosePlatform } from '../steps/platform/index.js'
import { copyContentStep } from '../steps/copy/index.js'
import { initOpenspec } from '../steps/openspec/index.js'
import { chooseModels } from '../steps/models/index.js'
import { tokenOptimizationStep } from '../steps/tools/index.js'
import { writeKitConfig } from '../steps/metadata/index.js'
import { npxCommand } from '../lib/package-identity.js'

export async function runWizard(version, { cwd = process.cwd() } = {}) {
  const logo = chalk.hex('#fe3d57')
  const bannerLines = [
    logo('                             '),
    logo('        ▒▒▒▒▒▒▒▒▒▒▒▒▒        '),
    logo('        ▒▒▓       ▓▒▓        '),
    logo('   ▒▒▒▒▒▒▓▒▒▒▒▒▒▒▒▒▓▓▒▒▒▒▒   '),
    logo('  ▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▓  '),
    logo(' ▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▓▓ '),
    logo(' ▓▒▒▒▒░░░▒▒▒▒▒▒▒▒▒▒▒░░░▒▒▒▓▓ '),
    logo('  ▓▓▓▓▒▒▒▓▓▓▓▓▓▓▓▓▓▓▒▒▒▓▓▓▓  '),
    logo('  ▓▓▒▒▒▒▒▒░▒▒▒▒▒▒▒░▒▒▒▒▒▒▓▓  '),
    logo('  ▓▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▓   '),
    logo('  ▓▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▓   '),
    logo('   ▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓    '),
    '',
    chalk.bold('        🧰 Software Factory kit') + chalk.dim(` v${version}`),
    chalk.dim('        Prepare your codebase for AI agents'),
  ]

  for (const line of bannerLines) console.log(line)
  console.log()
  console.log('  This tool will set up your project with a team of AI agents,')
  console.log('  install skills, select models, and configure OpenCode.')
  console.log()

  // Only wait for Enter in a real interactive TTY
  if (process.stdin.isTTY) {
    console.log(chalk.bold('  Press Enter to begin...'))
    console.log()
    await new Promise(resolve => {
      process.stdin.resume()
      process.stdin.once('data', () => {
        process.stdin.pause()
        resolve()
      })
    })
  }

  const longpathsConfigured = await ensureGitLongpaths(cwd)
  if (longpathsConfigured) console.log(chalk.dim('  Git long paths enabled for this repository.'))

  const scope = await chooseSourceScope({ cwd })

  const maxConcurrentAgents = await wizardSelect({
    message: 'Max concurrent agents:',
    default: 3,
    choices: [
      { name: '1', value: 1, description: 'Serial: one agent at a time' },
      { name: '2', value: 2, description: 'Conservative: lower resource usage' },
      { name: '3 (default)', value: 3, description: 'Recommended: balances speed vs MCP load' },
      { name: '4', value: 4, description: 'Higher parallelism' },
      { name: '5', value: 5, description: 'Maximum: needs more resources' },
    ],
  })

  const installScope = await wizardSelect({
    message: 'Install dependencies:',
    default: 'local',
    choices: [
      { name: 'Locally (default)', value: 'local', description: 'Install tools project-locally where possible' },
      { name: 'Globally', value: 'global', description: 'Install tools globally (affects all projects on this machine)' },
    ],
  })

  const ctx = { ...scope, maxConcurrentAgents, installScope, cwd }

  const { backlogPlatform, repoPlatform } = await choosePlatform()

  await copyContentStep({ backlogPlatform, repoPlatform }, ctx)

  const openspec = await initOpenspec({ cwd })

  const selectedModels = await chooseModels({ cwd })

  const tokenOpt = await tokenOptimizationStep({ ctx })
  const { rtk, quota, simpleEnglish, codegraph, memory, humanizer } = tokenOpt

  await writeKitConfig({
    ...ctx,
    backlogPlatform,
    repoPlatform,
    openspec,
    maxConcurrentAgents,
    installScope,
    additionalSkillsProvider: 'npx-skills',
    ...selectedModels,
    optionalTools: { rtk, quota, simpleEnglish, codegraph, memory, humanizer },
  })

  console.log()
  console.log(chalk.bold.green('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━'))
  console.log(chalk.bold.green('  Onboarding complete!'))
  console.log(chalk.bold.green('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━'))
  console.log()
  console.log('  The factory\'s agents read this repository\'s AGENTS.md and the documents it routes to.')
  console.log('  When the repository has none yet, the onboarding set drafts them in a pull request:')
  console.log(chalk.bold(`  ${npxCommand('onboard')}`) + chalk.dim('  then /repo-initialise in OpenCode'))
  console.log()
  console.log(chalk.dim('  Note: the first time you open OpenCode in this project,'))
  console.log(chalk.dim('  it will install plugin dependencies. You may see a black'))
  console.log(chalk.dim('  screen for a moment: this is normal. Wait for it to load.'))
  console.log()
  console.log(`  Source scope: ${ctx.sourceMode === 'parent-selected' ? ctx.sourceRoots.map(p => `../${p.split(/[/\\]/).pop()}`).join(', ') : 'current folder'}`)
  console.log()
}
