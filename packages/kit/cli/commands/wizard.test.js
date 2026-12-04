import { beforeEach, describe, expect, it, vi } from "vitest"

const { calls, step } = vi.hoisted(() => {
  const calls = []
  return { calls, step: (name, value) => vi.fn(async () => { calls.push(name); return value }) }
})

vi.mock("@inquirer/prompts", () => ({ select: vi.fn(async ({ default: fallback }) => { calls.push("select"); return fallback }) }))
vi.mock("./shared.js", () => ({ ensureGitLongpaths: step("longpaths", false) }))
vi.mock("../steps/source/index.js", () => ({ chooseSourceScope: step("source", { sourceMode: "current" }) }))
vi.mock("../steps/platform/index.js", () => ({ choosePlatform: step("platform", { backlogPlatform: "github", repoPlatform: "github" }) }))
vi.mock("../steps/copy/index.js", () => ({ copyContentStep: step("copy") }))
vi.mock("../steps/openspec/index.js", () => ({ initOpenspec: step("openspec", true) }))
vi.mock("../steps/models/index.js", () => ({ chooseModels: step("models", { models: {} }) }))
vi.mock("../steps/tools/index.js", () => ({ tokenOptimizationStep: step("optimization", {}) }))
vi.mock("../steps/metadata/index.js", () => ({ writeKitConfig: step("metadata") }))

import { runWizard } from "./wizard.js"
import { copyContentStep } from "../steps/copy/index.js"
import { writeKitConfig } from "../steps/metadata/index.js"

// Feature 007 KIT-11: the order matters (the copy needs the platform; the config is written
// last, from every answer) and nothing tested it.
describe("the onboarding wizard", () => {
  beforeEach(() => {
    calls.length = 0
    vi.spyOn(console, "log").mockImplementation(() => {})
  })

  it("runs its steps in order and writes the configuration last", async () => {
    await runWizard("0.0.0-test")
    // No clean step: the kit never deletes a repository's instruction files (feature 009 FR-038).
    expect(calls).toEqual(["longpaths", "source", "select", "select", "platform", "copy", "openspec", "models", "optimization", "metadata"])
  })

  it("copies for the chosen platforms and records every answer", async () => {
    await runWizard("0.0.0-test")
    expect(copyContentStep).toHaveBeenCalledWith({ backlogPlatform: "github", repoPlatform: "github" }, expect.objectContaining({ maxConcurrentAgents: 3, installScope: "local" }))
    expect(writeKitConfig).toHaveBeenCalledWith(expect.objectContaining({ backlogPlatform: "github", openspec: true, maxConcurrentAgents: 3, installScope: "local", additionalSkillsProvider: "npx-skills" }))
  })
})
