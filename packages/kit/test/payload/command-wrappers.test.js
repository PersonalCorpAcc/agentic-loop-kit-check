import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { commandDescription, commandDrift, commandFor, generatedCommands } from "../../scripts/write-commands.mjs"

const harness = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../payload")

function frontmatterDescription(file) {
  const match = /^---\n[\s\S]*?^description: (.+)$[\s\S]*?^---$/m.exec(fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n"))
  return match?.[1]
}

// Feature 007 KIT-10: the /plan-run wrapper still advertised "merge/PR/push" after the skill
// stopped doing that unattended, and dropped the arguments the loop passes it.
describe("the /plan-run command wrapper", () => {
  const wrapper = path.join(harness, ".agents/commands/plan-run.md")
  const skill = path.join(harness, ".agents/skills/plan-run/SKILL.md")

  it("describes the pipeline in the skill's own words", () => {
    const skillDescription = frontmatterDescription(skill).replace(/ Invoked by the \/plan-run command\.$/, "")
    expect(frontmatterDescription(wrapper)).toBe(skillDescription)
    expect(frontmatterDescription(wrapper)).not.toContain("merge/PR/push")
  })

  it("forwards its arguments to the skill", () => {
    expect(fs.readFileSync(wrapper, "utf8")).toMatch(/^\$ARGUMENTS$/m)
  })
})

// Deep review R9 (02/12/2026): a command was a hand-kept copy of its skill's name and
// description, and nine had drifted (repo-initialise still offered "a single form"). Each is now
// written from its skill's frontmatter by scripts/write-commands.mjs.
describe("the commands generated from skill frontmatter", () => {
  it("match what their skills declare", () => {
    expect(commandDrift()).toEqual([])
  })

  it("exist for every capability the loop calls, and for no skill that declares none", () => {
    const generated = Object.keys(generatedCommands())
    expect(generated).toContain("plan-run.md")
    expect(generated).not.toContain("guardrails-generic.md")
  })

  it("strip only the sentence naming who invokes the skill", () => {
    expect(commandDescription("Does a thing. Read-only. Invoked by /x and the plan-run pipeline.")).toBe("Does a thing. Read-only.")
    expect(commandFor("---\nname: x\ndescription: D.\nlicense: MIT\n---\n")).toBeNull()
    expect(commandFor('---\nname: x\ndescription: D.\nmetadata:\n  command: "true"\n  command-mode: "interactive"\n  command-arguments: "true"\n---\n'))
      .toBe("---\ndescription: D.\n---\n\nLoad the `x` skill and execute it in **interactive mode**.\n\nInput:\n\n$ARGUMENTS\n")
  })
})
