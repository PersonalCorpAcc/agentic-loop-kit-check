import { describe, expect, it } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const payload = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../payload")
const skills = path.join(payload, ".agents", "skills")

// Deep review D5 (01/12/2026): plan-story, which refine, audit and docs-audit call, loaded
// @user-story, an outside skill pinned with the hash "user-story-placeholder" that `update`
// never installed. A shipped skill now loads only skills the kit ships, or names an optional
// one as optional.
describe("the skills the kit ships", () => {
  const shipped = new Set(fs.readdirSync(skills))
  const optional = new Set(["humanizer"])

  it("load no skill the kit does not ship, unless it is named as optional", () => {
    const outside = []
    for (const name of shipped) {
      const text = fs.readFileSync(path.join(skills, name, "SKILL.md"), "utf-8")
      for (const [, loaded] of text.matchAll(/Load the `@([a-z0-9-]+)` skill/g)) {
        if (!shipped.has(loaded) && !optional.has(loaded) && loaded !== "guardrails-project") outside.push(`${name} -> @${loaded}`)
      }
    }
    expect(outside).toEqual([])
  })

  it("pin every locked skill to a real hash", () => {
    const lock = JSON.parse(fs.readFileSync(path.join(payload, "skills-lock.json"), "utf-8"))
    const unpinned = Object.entries(lock.skills).filter(([, entry]) => !/^[0-9a-f]{64}$/.test(entry.computedHash)).map(([name]) => name)
    expect(unpinned).toEqual([])
  })
})
