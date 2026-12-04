import { afterEach, beforeEach, describe, expect, it } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  canUpdateManagedFile,
  hashComparableFile,
  hashFile,
  manifestPath,
  matchesRecorded,
  readUpdateManifest,
  recordManagedFile,
  writeUpdateManifest,
} from "./update-manifest.js"

const lines = (...text) => `${text.join("\n")}\n`
const crlf = text => text.replace(/\n/g, "\r\n")

// Feature 007 KIT-11: these decide whether `update` may overwrite a file the project has
// edited, and their tests were deleted in 2d82066.
describe("the update manifest", () => {
  let dir

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-manifest-"))
  })

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  function write(relative, content) {
    const file = path.join(dir, relative)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content)
    return file
  }

  it("reads an absent or malformed manifest as empty", async () => {
    expect(await readUpdateManifest(dir)).toEqual({ version: 1, files: {} })
    write(manifestPath(), JSON.stringify({ version: 1, files: "nonsense" }))
    expect((await readUpdateManifest(dir)).files).toEqual({})
  })

  it("round-trips what it writes", async () => {
    const manifest = { version: 1, files: { "a/b.md": "abc" } }
    await writeUpdateManifest(manifest, dir)
    expect(await readUpdateManifest(dir)).toEqual(manifest)
  })

  it("records a hash under a forward-slash path, whatever the platform wrote", async () => {
    const source = write("source.md", "hello")
    const manifest = { version: 1, files: {} }
    await recordManagedFile(manifest, "a\\b\\c.md", source)
    expect(manifest.files).toEqual({ "a/b/c.md": await hashComparableFile(source) })
  })

  it("lets update overwrite a file that is absent, or unchanged since it was recorded", async () => {
    const manifest = { version: 1, files: {} }
    expect(await canUpdateManagedFile("missing.md", dir, manifest)).toBe(true)
    const file = write(".agents/skills/x/SKILL.md", "installed")
    await recordManagedFile(manifest, ".agents/skills/x/SKILL.md", file)
    expect(await canUpdateManagedFile(".agents/skills/x/SKILL.md", dir, manifest)).toBe(true)
  })

  it("keeps a file the project edited, or one it never recorded", async () => {
    const manifest = { version: 1, files: {} }
    const file = write("AGENTS.md", "installed")
    expect(await canUpdateManagedFile("AGENTS.md", dir, manifest)).toBe(false)
    await recordManagedFile(manifest, "AGENTS.md", file)
    fs.writeFileSync(file, "edited by the project")
    expect(await canUpdateManagedFile("AGENTS.md", dir, manifest)).toBe(false)
  })

  // Feature 009 FR-030: two differences are the kit's own doing, not a project's edit.
  it("compares without line endings or what lies between a marker pair", async () => {
    const block = ["<!-- KIT-PLATFORM-SHIP-START -->", "<!-- KIT-PLATFORM-SHIP-END -->"]
    const shipped = write("shipped.md", lines("a", ...block, "b"))
    const patched = write("patched.md", crlf(lines("a", block[0], "gh pr create", block[1], "b")))
    expect(await hashComparableFile(patched)).toBe(await hashComparableFile(shipped))
    const edited = write("edited.md", lines("a", ...block, "b, edited"))
    expect(await hashComparableFile(edited)).not.toBe(await hashComparableFile(shipped))
  })

  it("never lets one block's content hide behind another block's end", async () => {
    const a = write("a.md", lines("<!-- KIT-PLATFORM-SHIP-START -->", "x", "<!-- KIT-PLATFORM-REVIEW-END -->", "kept", "<!-- KIT-PLATFORM-SHIP-END -->"))
    const b = write("b.md", lines("<!-- KIT-PLATFORM-SHIP-START -->", "x", "<!-- KIT-PLATFORM-REVIEW-END -->", "edited", "<!-- KIT-PLATFORM-SHIP-END -->"))
    expect(await hashComparableFile(a)).toBe(await hashComparableFile(b))
    const outside = write("c.md", lines("<!-- KIT-PLATFORM-SHIP-START -->", "<!-- KIT-PLATFORM-SHIP-END -->", "<!-- KIT-PLATFORM-REVIEW-END -->"))
    const outsideEdited = write("d.md", lines("<!-- KIT-PLATFORM-SHIP-START -->", "<!-- KIT-PLATFORM-SHIP-END -->", "edited", "<!-- KIT-PLATFORM-REVIEW-END -->"))
    expect(await hashComparableFile(outside)).not.toBe(await hashComparableFile(outsideEdited))
  })

  it("lets update refresh a file whose only differences are a patched block and CRLF", async () => {
    const slot = ["<!-- KIT-PLATFORM-ARCHIVE-START -->", "<!-- KIT-PLATFORM-ARCHIVE-END -->"]
    const file = write(".agents/skills/x/SKILL.md", lines("a", ...slot))
    const manifest = { version: 1, files: {} }
    await recordManagedFile(manifest, ".agents/skills/x/SKILL.md", file)
    fs.writeFileSync(file, crlf(lines("a", slot[0], "gh pr create --base dev", slot[1])))
    expect(await canUpdateManagedFile(".agents/skills/x/SKILL.md", dir, manifest)).toBe(true)
  })

  it("still accepts a raw hash a manifest from before FR-030 recorded", async () => {
    const file = write("AGENTS.md", crlf(lines("a", "<!-- KIT-PLATFORM-WORKFLOW-START -->", "x", "<!-- KIT-PLATFORM-WORKFLOW-END -->")))
    const manifest = { version: 1, files: { "AGENTS.md": await hashFile(file) } }
    expect(await matchesRecorded(manifest.files["AGENTS.md"], file)).toBe(true)
    expect(await canUpdateManagedFile("AGENTS.md", dir, manifest)).toBe(true)
    expect(await matchesRecorded(undefined, file)).toBe(false)
  })
})
