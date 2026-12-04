import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { SystemReminders, refusalFor } from "./system-reminders.js"

describe("SystemReminders", () => {
  it("reminds an agent to load its abilities before work", async () => {
    const plugin = await SystemReminders({ directory: process.cwd() })
    const output = {
      messages: [{
        info: { role: "user", sessionID: "session-1", agent: "missing-agent" },
        parts: [{ type: "text", text: "Implement the change" }],
      }],
    }

    await plugin["chat.message"]({ sessionID: "session-1", agent: "missing-agent" })
    await plugin["experimental.chat.messages.transform"]({}, output)

    expect(output.messages[0].parts[0].text).toContain("guardrails-generic")
  })

  it("stops reminding after the required guardrail loads", async () => {
    const plugin = await SystemReminders({ directory: process.cwd() })
    const output = {
      messages: [{
        info: { role: "user", sessionID: "session-2", agent: "missing-agent" },
        parts: [{ type: "text", text: "Implement the change" }],
      }],
    }

    await plugin["chat.message"]({ sessionID: "session-2", agent: "missing-agent" })
    await plugin["tool.execute.after"]({ tool: "skill", sessionID: "session-2", args: { name: "guardrails-generic" } })
    await plugin["experimental.chat.messages.transform"]({}, output)

    expect(output.messages[0].parts[0].text).not.toContain("system-reminder")
  })
})

// Feature 009 FR-034: the guardrails enforced, not only requested.
describe("the guard", () => {
  let repo

  beforeAll(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), "kit-guard-"))
    execFileSync("git", ["-c", "init.defaultBranch=main", "init", "-q"], { cwd: repo })
    execFileSync("git", ["config", "init.defaultBranch", "main"], { cwd: repo })
  })

  afterAll(() => {
    fs.rmSync(repo, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  })

  const bash = command => refusalFor(repo, "bash", { command })

  it.each([
    "git add -A",
    "git add .",
    "git add --all && git commit -m x",
    "git -C sub add -- .",
    "git commit -am \"wip\"",
    "git commit --all -m x",
    "git clean -fd",
    "git reset --hard HEAD~1",
    "git stash drop",
    "git stash clear",
    "git checkout .",
    "git restore -- .",
    "git push --force origin feature/x",
    "git push -f origin feature/x",
    "git push origin main",
    "git push origin HEAD:main",
    "git push origin +main",
    "git push",
    "git push origin",
    "echo x > /tmp/notes.txt",
    "mktemp -d",
    "cp a.txt $TMPDIR/a.txt",
  ])("refuses %s", async command => {
    expect(await bash(command)).toMatch(/^Refused by the kit's guardrails/)
  })

  it.each([
    "git add -- src/a.ts src/b.ts",
    "git add ./src/a.ts",
    "git commit -m \"add -a flag and clean up .\"",
    "git commit --amend --no-edit",
    "git clean -f -- .opencode/.tmp/run",
    "git clean -n",
    "git reset --soft HEAD~1",
    "git stash list",
    "git checkout -- src/a.ts",
    "git push --force-with-lease origin feature/x",
    "git push -u origin feature/main-menu",
    "git status && git diff",
    "echo x > .opencode/.tmp/notes.txt",
    "cat /tmp/gh-aw/aw-prompts/prompt.txt > .opencode/.tmp/prompt.txt",
  ])("allows %s", async command => {
    expect(await bash(command)).toBeNull()
  })

  it("refuses a write or edit outside the repository, and allows one inside it", async () => {
    expect(await refusalFor(repo, "write", { filePath: path.join(os.tmpdir(), "elsewhere.md") })).toMatch(/outside the repository/)
    expect(await refusalFor(repo, "edit", { filePath: path.join(repo, ".opencode", ".tmp", "a.md") })).toBeNull()
    expect(await refusalFor(repo, "write", { filePath: "relative/a.md" })).toBeNull()
  })

  it("fails closed on a refusal: the hook throws, so the call never runs", async () => {
    const plugin = await SystemReminders({ directory: repo })
    await expect(plugin["tool.execute.before"]({ tool: "bash" }, { args: { command: "git reset --hard" } })).rejects.toThrow(/git reset --hard/)
    await expect(plugin["tool.execute.before"]({ tool: "bash" }, { args: { command: "git status" } })).resolves.toBeUndefined()
  })

  it("fails open on its own error: a guard that cannot tell lets the call run", async () => {
    const plugin = await SystemReminders({ directory: repo })
    const broken = { get args() { throw new Error("no args") } }
    await expect(plugin["tool.execute.before"]({ tool: "bash" }, broken)).resolves.toBeUndefined()
    await expect(plugin["tool.execute.before"](undefined, undefined)).resolves.toBeUndefined()
  })

  it("does not guess a default branch it cannot find", async () => {
    const bare = fs.mkdtempSync(path.join(os.tmpdir(), "kit-guard-none-"))
    try {
      expect(await refusalFor(path.join(bare, "missing"), "bash", { command: "git push origin main" })).toBeNull()
    } finally {
      fs.rmSync(bare, { recursive: true, force: true })
    }
  })
})
