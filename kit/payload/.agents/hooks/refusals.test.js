// Feature 011 FR-006 to FR-008: one refusal list, the same verdict and the same words under every
// engine. Each case runs through the OpenCode plugin's hook and the Claude Code pre-tool hook.
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { SystemReminders } from "../../.opencode/plugins/system-reminders.js"
import { hook } from "./claude-pre-tool.mjs"
import { refusalFor } from "./refusals.mjs"

let repo

beforeAll(() => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), "kit-refusals-"))
  execFileSync("git", ["-c", "init.defaultBranch=main", "init", "-q"], { cwd: repo })
  execFileSync("git", ["config", "init.defaultBranch", "main"], { cwd: repo })
})

afterAll(() => {
  fs.rmSync(repo, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

/** What OpenCode's plugin does with a bash call: the refusal it throws, or null. */
async function underOpenCode(tool, args) {
  const plugin = await SystemReminders({ directory: repo })
  try {
    await plugin["tool.execute.before"]({ tool }, { args })
    return null
  } catch (error) {
    return error.message
  }
}

/** What Claude Code's hook does with the same call: the refusal on standard error, or null. */
async function underClaudeCode(toolName, toolInput) {
  const { code, stderr } = await hook(JSON.stringify({ tool_name: toolName, tool_input: toolInput, cwd: repo }))
  return code === 2 ? stderr : null
}

const bashUnderBoth = async command => [await underOpenCode("bash", { command }), await underClaudeCode("Bash", { command })]

describe("the rules carried over from the OpenCode plugin", () => {
  it.each([
    "git add -A",
    "git commit -am \"wip\"",
    "git clean -fd",
    "git reset --hard HEAD~1",
    "git stash drop",
    "git checkout .",
    "git push --force origin feature/x",
    "git push origin main",
    "echo x > /tmp/notes.txt",
  ])("refuses %s under both engines with the same words", async command => {
    const [opencode, claude] = await bashUnderBoth(command)
    expect(opencode).toMatch(/^Refused by the kit's guardrails/)
    expect(claude).toBe(opencode)
  })
})

describe("the rules new in feature 011", () => {
  it.each([
    "gh pr merge 12 --squash --delete-branch",
    "gh pr merge 12 -d",
    "git push origin --delete feature/x",
    "git push origin -d feature/x",
    "git push origin :feature/x",
    "git branch -D feature/x",
    "git branch --delete --force feature/x",
    "git branch -f --delete feature/x",
    "git rebase --onto main old feature/x",
    // Deep review D10: what the unattended contract forbade and the hook allowed.
    "git add -u",
    "git add --update",
    "git add src/",
    "gh api -X DELETE repos/o/r/git/refs/heads/feature/x",
    "gh api --method DELETE repos/o/r/git/refs/heads/feature/x",
  ])("refuses %s under both engines with the same words", async command => {
    const [opencode, claude] = await bashUnderBoth(command)
    expect(opencode).toMatch(/^Refused by the kit's guardrails/)
    expect(claude).toBe(opencode)
  })

  it.each([
    "gh pr merge 12 --squash",
    "git push -u origin feature/x",
    "git push origin feature/x:feature/x",
    "git branch -d feature/x",
    "git branch feature/y",
    "git rebase main",
    "git commit -m \"git branch -D is refused\"",
    "git add -- src/app.ts docs/notes.md",
    "gh api repos/o/r/git/refs/heads/feature/x",
    "gh api -X DELETE repos/o/r/issues/comments/9",
  ])("allows %s under both engines", async command => {
    expect(await bashUnderBoth(command)).toEqual([null, null])
  })
})

describe("the Claude Code hook", () => {
  it("refuses a write outside the repository and allows one inside it, as the plugin does", async () => {
    const outside = path.join(os.tmpdir(), "elsewhere.md")
    const claude = await underClaudeCode("Write", { file_path: outside, content: "x" })
    expect(claude).toBe(await underOpenCode("write", { filePath: outside }))
    expect(claude).toMatch(/outside the repository/)
    expect(await underClaudeCode("Edit", { file_path: path.join(repo, "a.md") })).toBeNull()
  })

  it("lets a tool it does not check through", async () => {
    expect(await underClaudeCode("Read", { file_path: "/etc/hosts" })).toBeNull()
  })

  it("fails open on its own failure and says so", async () => {
    const { code, stderr } = await hook("not json")
    expect(code).toBe(0)
    expect(stderr).toMatch(/check failed open/)
  })

  it("reads the project directory from the call, then from CLAUDE_PROJECT_DIR", async () => {
    const outside = path.join(os.tmpdir(), "elsewhere.md")
    const { code } = await hook(JSON.stringify({ tool_name: "Write", tool_input: { file_path: outside } }), { CLAUDE_PROJECT_DIR: repo }, os.homedir())
    expect(code).toBe(2)
  })
})

describe("one list", () => {
  it("is what the OpenCode plugin enforces", async () => {
    expect(await refusalFor(repo, "bash", { command: "git branch -D x" })).toBe(await underOpenCode("bash", { command: "git branch -D x" }))
  })
})
