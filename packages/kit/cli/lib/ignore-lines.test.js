import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { IGNORED_ENTRIES, MANIFEST_FILE, mergeIgnoreLines } from "./paths.js"

const harness = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../payload")

// Feature 007 DEL-17 follow-up: `update` from a fresh clone refreshed nothing, because the
// manifest that records what the kit wrote was ignored and existed only where it was installed.
describe("the .opencode/.gitignore the kit writes", () => {
  it("no longer ignores the managed-file manifest, and removes an older kit's entry for it", () => {
    expect(IGNORED_ENTRIES).not.toContain(MANIFEST_FILE)
    const older = ["node_modules", "kit-run.json", MANIFEST_FILE, "my-own-entry"]
    const merged = mergeIgnoreLines(older)
    expect(merged).not.toContain(MANIFEST_FILE)
    expect(merged).toContain("my-own-entry")
    expect(merged.slice(0, 2)).toEqual(["node_modules", "kit-run.json"])
    for (const entry of IGNORED_ENTRIES) expect(merged).toContain(entry)
  })

  it("ships a template that matches the entries the kit requires", () => {
    const template = readFileSync(path.join(harness, ".opencode", "_gitignore"), "utf8").split("\n").map(l => l.trim()).filter(Boolean)
    expect(template).not.toContain(MANIFEST_FILE)
    // Both ways: the comment in paths.js says the two lists mirror each other, and they had
    // drifted (the template had `tmp/`, neither had the `.tmp/` the refusals use; D12).
    expect([...template].sort()).toEqual([...IGNORED_ENTRIES].sort())
    expect(template).toContain(".tmp/")
  })
})
