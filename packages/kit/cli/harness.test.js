import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { parse as parseJsonc } from "jsonc-parser"
import { describe, expect, it } from "vitest"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const CONTENT_DIR = path.resolve(__dirname, "../payload")

describe("OpenCode config template", () => {
  it("ships the project config as root JSONC", () => {
    expect(fs.existsSync(path.join(CONTENT_DIR, "opencode.jsonc"))).toBe(true)
    expect(fs.existsSync(path.join(CONTENT_DIR, ".opencode", "opencode.json"))).toBe(false)
  })

  it("pins external OpenCode plugins, loads the kit's guidance, and configures no browser server", () => {
    const config = parseJsonc(fs.readFileSync(path.join(CONTENT_DIR, "opencode.jsonc"), "utf-8"))
    const packageConfig = JSON.parse(fs.readFileSync(path.join(CONTENT_DIR, ".opencode", "package.json"), "utf-8"))
    const quota = JSON.parse(fs.readFileSync(path.join(__dirname, "presets", "quota.json"), "utf-8"))

    expect(config.plugin).toEqual([
      "@mohak34/opencode-notifier@0.2.8",
    ])
    expect(config.mcp?.["agent-browser"]).toBeUndefined()
    expect(config.instructions).toEqual(["AGENTS.md", ".agents/KIT.md"])
    expect(config.plugin.join(" ")).not.toContain("@different-ai/opencode-browser")
    expect(packageConfig.dependencies["@opencode-ai/plugin"]).toBe("1.18.19")
    expect(packageConfig.dependencies["@opentui/core"]).toBe("0.5.6")
    expect(packageConfig.dependencies["@different-ai/opencode-browser"]).toBeUndefined()
    expect(packageConfig.dependencies["@mohak34/opencode-notifier"]).toBe("0.2.8")
    expect(quota.plugin).toBe("@slkiser/opencode-quota@4.2.0")
  })

  it("ships the always-on system reminder plugin", () => {
    const plugin = fs.readFileSync(path.join(CONTENT_DIR, ".opencode", "plugins", "system-reminders.js"), "utf-8")

    expect(plugin).toContain("experimental.chat.messages.transform")
    expect(plugin).toContain("guardrails-generic")
  })
})

function skill(name, file = "SKILL.md") {
  return fs.readFileSync(path.join(CONTENT_DIR, ".agents", "skills", name, file), "utf-8")
}

describe("planning skill templates", () => {
  it("ships repo audit and verification commands with their matching skills", () => {
    const auditCommand = fs.readFileSync(path.join(CONTENT_DIR, ".agents", "commands", "repo-audit.md"), "utf-8")
    const verifyCommand = fs.readFileSync(path.join(CONTENT_DIR, ".agents", "commands", "repo-verify.md"), "utf-8")
    const audit = skill("repo-audit")
    const verify = skill("repo-verify")

    expect(auditCommand).toContain("Load the `repo-audit` skill")
    expect(verifyCommand).toContain("Load the `repo-verify` skill")
    expect(audit).toContain("without modifying files")
    expect(audit).toContain("fullstack-engineer.md")
    expect(verify).toContain("git diff")
    expect(verify).toContain("dependency manifest changes")
    expect(verify).toContain("immutable dependency install or restore command")
    expect(verify).toContain("build command, and test command")
  })

  it("keeps plan-explore as an openspec-explore facade", () => {
    const explore = skill("plan-explore")

    expect(explore).toContain("Load `@openspec-explore` and follow every step defined in it.")
    expect(explore).not.toContain("requirement-model.md")
    expect(explore).not.toContain("exploration-brief.md")
  })

  it("makes plan-run exploration think before it validates code", () => {
    const goal = skill("plan-run")

    expect(goal).toContain("Load `plan-explore`")
    expect(goal).toContain("Require an in-memory `EXPLORATION_BRIEF`")
  })

  it("requires workers for annotated OpenSpec tasks", () => {
    const apply = skill("plan-implement")
    const propose = skill("plan-propose")

    expect(apply).toContain("never become sequential lead work")
    expect(apply).toContain("resolve every task's annotated worker")
    expect(apply).toContain("missing worker stops the stage before spawning")
    expect(propose).toContain("never substitute the lead or an obsolete generic agent name")
    expect(propose).not.toContain("or use `fullstack-engineer`")
    expect(propose).not.toContain("basic-engineer")
  })

  it("keeps optional optimization guidance behind markers", () => {
    const apply = skill("plan-implement")

    expect(apply).toContain("<!-- KIT-OPTIMISATION-CODEGRAPH-START -->")
    expect(apply).toContain("<!-- KIT-OPTIMISATION-MEMORY-START -->")
    expect(apply).not.toContain("codegraph_explore")
    expect(apply).not.toContain("Agentmemory")
  })

  it("keeps phase procedures with their owning skills", () => {
    const goal = skill("plan-run")
    const apply = skill("plan-implement")
    const archive = skill("plan-archive")

    expect(goal).toContain("every task complete and `VERIFIED`")
    expect(goal).toContain("Require `ARCHIVED_OK` and the archive path")
    expect(apply).toContain("Every command must exit 0")
    expect(archive).toContain("run the archive once more and repeat the check")
    expect(goal).toContain("then load `repo-verify`")
  })

  it("keeps plan-run as a compact orchestrator", () => {
    const goal = skill("plan-run")
    const output = skill("plan-run", "output-interactive.md")

    expect(goal.split("\n").length).toBeLessThan(140)
    expect(goal).toContain("follow the [branching procedure](branching.md)")
    expect(goal).toContain("follow [output-unattended.md](output-unattended.md)")
    expect(output).toContain("## Final report")
  })

  it("keeps temporary artifacts inside the repository", () => {
    expect(skill("guardrails-generic")).toContain("$REPO_ROOT/.opencode/.tmp/")
  })
})
