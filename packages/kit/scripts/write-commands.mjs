#!/usr/bin/env node
// Writes payload/.agents/commands/<name>.md from each skill's frontmatter (deep review R9,
// 02/12/2026). A command was a hand-kept second copy of its skill's name and description; now a
// skill whose frontmatter has `metadata.command: "true"` gets its command generated, and
// `--check` fails when a committed command differs from what its skill says. A command with no
// skill of its name would be kept by hand; there are none today.
//
//   metadata:
//     command: "true"                 the skill has a slash command of its name
//     command-mode: interactive       "execute it in **interactive mode**" (default: follow every step)
//     command-with: "<text>"          appended to the mode sentence: "... with <text>"
//     command-arguments: "true"       the command forwards $ARGUMENTS to the skill
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const PAYLOAD = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'payload', '.agents')

/** The flat keys of a SKILL.md frontmatter, and its one-level `metadata` map. */
export function frontmatter(text) {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(text.replace(/\r\n/g, '\n'))
  if (!match) throw new Error('no frontmatter')
  const fields = { metadata: {} }
  let inMetadata = false
  for (const line of match[1].split('\n')) {
    const nested = /^ {2}([a-z-]+): (.*)$/.exec(line)
    const top = /^([a-z-]+):(?: (.*))?$/.exec(line)
    if (inMetadata && nested) fields.metadata[nested[1]] = unquote(nested[2])
    else if (top) {
      inMetadata = top[1] === 'metadata'
      if (!inMetadata) fields[top[1]] = unquote(top[2] ?? '')
    }
  }
  return fields
}

function unquote(value) {
  return /^"(.*)"$/.test(value) ? JSON.parse(value) : value
}

/** The description a command shows: its skill's, without the sentence naming who invokes it. */
export function commandDescription(skillDescription) {
  return skillDescription.replace(/ Invoked by [^.]*\.$/, '')
}

/** The command file for a skill, or null when the skill has no command. */
export function commandFor(skillText) {
  const { name, description, metadata } = frontmatter(skillText)
  if (metadata.command !== 'true') return null
  const mode = metadata['command-mode']
  const how = mode
    ? `execute it in **${mode} mode**${metadata['command-with'] ? ` with ${metadata['command-with']}` : ''}.`
    : 'follow every step defined in it.'
  const input = metadata['command-arguments'] === 'true' ? '\n\nInput:\n\n$ARGUMENTS' : ''
  return `---\ndescription: ${commandDescription(description)}\n---\n\nLoad the \`${name}\` skill and ${how}${input}\n`
}

/** Every generated command, keyed by its file name. */
export function generatedCommands(payload = PAYLOAD) {
  const out = {}
  for (const entry of fs.readdirSync(path.join(payload, 'skills'), { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const text = fs.readFileSync(path.join(payload, 'skills', entry.name, 'SKILL.md'), 'utf8')
    const command = commandFor(text)
    if (command) out[`${entry.name}.md`] = command
  }
  return out
}

/** What differs between the committed commands and the generated ones. */
export function commandDrift(payload = PAYLOAD) {
  const generated = generatedCommands(payload)
  const dir = path.join(payload, 'commands')
  const committed = fs.readdirSync(dir).filter((file) => file.endsWith('.md'))
  const drift = []
  for (const [file, text] of Object.entries(generated)) {
    const current = fs.existsSync(path.join(dir, file)) ? fs.readFileSync(path.join(dir, file), 'utf8') : null
    if (current !== text) drift.push(file)
  }
  for (const file of committed) {
    const skill = path.join(payload, 'skills', file.replace(/\.md$/, ''), 'SKILL.md')
    if (fs.existsSync(skill) && !(file in generated)) drift.push(`${file} (its skill does not declare a command)`)
  }
  return drift
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) {
    const drift = commandDrift()
    if (drift.length) {
      console.error(`commands differ from their skills; run node scripts/write-commands.mjs:\n  ${drift.join('\n  ')}`)
      process.exit(1)
    }
  } else {
    for (const [file, text] of Object.entries(generatedCommands())) fs.writeFileSync(path.join(PAYLOAD, 'commands', file), text)
  }
}
