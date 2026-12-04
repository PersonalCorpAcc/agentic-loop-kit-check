import fse from "fs-extra"
import path from "path"
import { info, success, warn } from "../../lib/exec.js"

// The kit's one entry in a project's Claude Code settings: the pre-tool hook that enforces the
// refusals every engine shares (feature 011 FR-007). JSON carries no marker, so the entry is
// recognised by its command; every other key, hook and ordering in the file is the project's
// and is kept as it was (FR-009).
export const SETTINGS_FILE = ".claude/settings.json"
export const HOOK_SCRIPT = ".agents/hooks/claude-pre-tool.mjs"
export const HOOK_COMMAND = `node "$CLAUDE_PROJECT_DIR/${HOOK_SCRIPT}"`
const MATCHER = "Bash|Write|Edit|MultiEdit"

export const kitEntry = () => ({ matcher: MATCHER, hooks: [{ type: "command", command: HOOK_COMMAND }] })

const isKitEntry = (entry) => Array.isArray(entry?.hooks) && entry.hooks.some((h) => typeof h?.command === "string" && h.command.includes(HOOK_SCRIPT))

function indentOf(text) {
  return /^[ \t]*\{\s*\n([ \t]+)"/.exec(text)?.[1] ?? "  "
}

/**
 * Adds or refreshes the kit's hook entry in `.claude/settings.json`. Returns what it did:
 * "written", "current", or "kept" (a file that is not a JSON object, left alone and reported).
 */
export async function writeClaudeSettings(cwd) {
  const file = path.join(cwd, ...SETTINGS_FILE.split("/"))
  let text = null
  let settings = {}
  if (await fse.pathExists(file)) {
    text = await fse.readFile(file, "utf-8")
    try {
      settings = JSON.parse(text)
    } catch {
      settings = null
    }
    if (settings === null || typeof settings !== "object" || Array.isArray(settings)) {
      warn(`Kept ${SETTINGS_FILE}: it is not a JSON object, so the kit's refusals are not enforced under Claude Code here`)
      return "kept"
    }
  }
  const hooks = settings.hooks && typeof settings.hooks === "object" ? settings.hooks : {}
  const pre = Array.isArray(hooks.PreToolUse) ? hooks.PreToolUse : []
  const at = pre.findIndex(isKitEntry)
  const next = at === -1 ? [...pre, kitEntry()] : pre.map((entry, i) => (i === at ? kitEntry() : entry))
  const updated = { ...settings, hooks: { ...hooks, PreToolUse: next } }
  const content = `${JSON.stringify(updated, null, text ? indentOf(text) : "  ")}\n`
  if (text !== null && JSON.stringify(JSON.parse(text)) === JSON.stringify(updated)) {
    info(`${SETTINGS_FILE} already carries the kit's pre-tool hook`)
    return "current"
  }
  await fse.ensureDir(path.dirname(file))
  await fse.writeFile(file, content, "utf-8")
  success(`${SETTINGS_FILE}: the kit's pre-tool hook enforces its refusals under Claude Code`)
  return "written"
}
