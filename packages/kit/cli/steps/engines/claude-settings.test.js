// Feature 011 FR-007, FR-009: the kit adds its pre-tool hook to .claude/settings.json and keeps
// everything else in the file exactly as the project wrote it.
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("../../lib/exec.js")

import { HOOK_COMMAND, HOOK_SCRIPT, SETTINGS_FILE, kitEntry, writeClaudeSettings } from "./claude-settings.js"

let cwd
const file = () => path.join(cwd, ...SETTINGS_FILE.split("/"))
const read = () => fs.readFileSync(file(), "utf-8")
const write = text => {
  fs.mkdirSync(path.dirname(file()), { recursive: true })
  fs.writeFileSync(file(), text)
}

beforeEach(() => {
  cwd = fs.mkdtempSync(path.join(os.tmpdir(), "kit-claude-settings-"))
})

afterEach(() => {
  fs.rmSync(cwd, { recursive: true, force: true })
})

describe("the kit's Claude Code hook entry", () => {
  it("names the shipped hook script, for the tools it checks", () => {
    expect(HOOK_COMMAND).toContain(HOOK_SCRIPT)
    expect(kitEntry().matcher.split("|")).toEqual(expect.arrayContaining(["Bash", "Write", "Edit"]))
  })

  it("creates the settings file with only its entry when there is none", async () => {
    expect(await writeClaudeSettings(cwd)).toBe("written")
    expect(JSON.parse(read())).toEqual({ hooks: { PreToolUse: [kitEntry()] } })
  })

  it("adds its entry after the project's own hooks and keeps every other key", async () => {
    const theirs = { matcher: "Bash", hooks: [{ type: "command", command: "./lint.sh" }] }
    write(`${JSON.stringify({ model: "x", hooks: { PreToolUse: [theirs], Stop: [{ hooks: [] }] }, permissions: { allow: ["Read"] } }, null, 4)}\n`)
    expect(await writeClaudeSettings(cwd)).toBe("written")
    const after = JSON.parse(read())
    expect(after.hooks.PreToolUse).toEqual([theirs, kitEntry()])
    expect(after.hooks.Stop).toEqual([{ hooks: [] }])
    expect(after.model).toBe("x")
    expect(after.permissions).toEqual({ allow: ["Read"] })
    expect(read()).toMatch(/^\{\n {4}"/)
  })

  it("refreshes its own entry in place and writes nothing when it is current", async () => {
    const stale = { matcher: "Bash", hooks: [{ type: "command", command: `node ${HOOK_SCRIPT} --old` }] }
    const theirs = { matcher: "Write", hooks: [{ type: "command", command: "./check.sh" }] }
    write(JSON.stringify({ hooks: { PreToolUse: [stale, theirs] } }))
    expect(await writeClaudeSettings(cwd)).toBe("written")
    expect(JSON.parse(read()).hooks.PreToolUse).toEqual([kitEntry(), theirs])
    const before = read()
    expect(await writeClaudeSettings(cwd)).toBe("current")
    expect(read()).toBe(before)
  })

  it("leaves a file that is not a JSON object alone and reports it", async () => {
    write("{ not json")
    expect(await writeClaudeSettings(cwd)).toBe("kept")
    expect(read()).toBe("{ not json")
  })
})
