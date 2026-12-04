import fse from 'fs-extra'
import path from 'node:path'
import { parse, stripComments } from 'jsonc-parser'
import { info, success, warn } from '../../lib/exec.js'
import { npxCommand } from '../../lib/package-identity.js'

// The root opencode.jsonc is user-owned, but when it is tracked the loop's
// CI merge step reads it with jq, which rejects comments with an error that
// names neither the file nor the reason. Detection here is JSON.parse, the
// same bar jq applies; repair strips comments and trailing commas only
// (feature 004, FR-024). The reason is named: a trailing comma or a syntax
// error was once reported as comments (feature 007 T187, 03 G9).

const CONFIG = 'opencode.jsonc'

export async function checkStrict(cwd) {
  const file = path.join(cwd, CONFIG)
  if (!await fse.pathExists(file)) return { present: false, strict: true, commentLines: 0 }
  const text = await fse.readFile(file, 'utf-8')
  try {
    JSON.parse(text)
    return { present: true, strict: true, commentLines: 0 }
  } catch {
    const stripped = stripComments(text)
    const strippedLines = stripped.split(/\r?\n/)
    const commentLines = text.split(/\r?\n/).filter((line, i) => line !== strippedLines[i]).length
    const errors = []
    parse(text, errors, { allowTrailingComma: true })
    if (errors.length > 0) return { present: true, strict: false, commentLines, reason: 'invalid', offset: errors[0].offset }
    let trailingCommas = false
    try {
      JSON.parse(stripped)
    } catch {
      trailingCommas = true
    }
    return { present: true, strict: false, commentLines, reason: trailingCommas ? 'trailing-commas' : 'comments' }
  }
}

/** What stops a strict parse, in words: comments, trailing commas, or a syntax error. */
export function describeProblem(state) {
  if (state.reason === 'invalid') return `is not valid JSON (parse error at offset ${state.offset})`
  const parts = []
  if (state.commentLines > 0) parts.push(`comments on ${state.commentLines} line(s)`)
  if (state.reason === 'trailing-commas') parts.push('trailing commas')
  return `contains ${parts.join(' and ')}`
}

export async function repairStrict(cwd) {
  const file = path.join(cwd, CONFIG)
  const state = await checkStrict(cwd)
  if (!state.present) return { ...state, repaired: false }
  if (state.strict) return { ...state, repaired: false }
  const text = await fse.readFile(file, 'utf-8')
  const errors = []
  const parsed = parse(text, errors, { allowTrailingComma: true })
  if (errors.length > 0 || typeof parsed !== 'object' || parsed === null) {
    return { ...state, repaired: false, error: `parse error at offset ${errors[0]?.offset ?? 'unknown'}` }
  }
  await fse.writeFile(file, `${JSON.stringify(parsed, null, 2)}\n`, 'utf-8')
  return { ...state, repaired: true }
}

/** One-line advice printed by install and update; never rewrites. */
export async function reportStrict(cwd) {
  const state = await checkStrict(cwd)
  if (state.present && !state.strict) {
    const fix = state.reason === 'invalid' ? 'Fix it by hand.' : `Run \`${npxCommand('strict-config')}\` to remove them.`
    warn(`${CONFIG} ${describeProblem(state)}; the loop's CI merge step rejects it when tracked. ${fix}`)
  }
  return state
}

/** The `strict-config` single command. `--check` reports only: exit 0 strict, 2 comments. */
export async function runStrictConfig({ check = false, cwd } = {}) {
  const state = await checkStrict(cwd)
  if (!state.present) {
    info(`${CONFIG} not found; nothing to check.`)
    return 0
  }
  if (state.strict) {
    success(`${CONFIG} is already strict JSON.`)
    return 0
  }
  if (check) {
    warn(`${CONFIG} ${describeProblem(state)}.`)
    return 2
  }
  const result = await repairStrict(cwd)
  if (!result.repaired) {
    warn(`${CONFIG} could not be repaired: ${result.error}. File left untouched.`)
    return 1
  }
  success(`${CONFIG} rewritten as strict JSON; ${result.commentLines} comment line(s)${result.reason === 'trailing-commas' ? ' and trailing commas' : ''} removed, every key and value kept.`)
  return 0
}
