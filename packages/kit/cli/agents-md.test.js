import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

// AGENTS.md is required reading before changing this package, and its layout section described
// src/ and content/ for months after they had gone (feature 007 KIT-07). Every path it names must exist.
describe("AGENTS.md", () => {
  it("names only paths that exist", () => {
    const text = readFileSync(path.join(root, "AGENTS.md"), "utf8").replaceAll("\r\n", "\n")
    const block = /## Architecture\n\n```\n([\s\S]*?)\n```/.exec(text)?.[1] ?? ""
    expect(block).not.toBe("")
    const missing = []
    let parent = ""
    for (const line of block.split("\n")) {
      const match = /^( *)(\S+)/.exec(line)
      if (!match) continue
      const name = match[2]
      const nested = match[1].length > 0
      const relative = nested ? path.join(parent, name) : name
      if (!nested) parent = name
      if (!existsSync(path.join(root, relative))) missing.push(relative)
    }
    expect(missing).toEqual([])
  })
})
