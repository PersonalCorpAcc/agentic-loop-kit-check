import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { DEFAULT_LIMITS, RULES, addedLines, compileRules, evaluate, kindOf, languageOf, lineKinds, main, readConfig } from "./diff-budget.mjs"

const compiled = compileRules()
const kinds = (file, text) => lineKinds(text, languageOf(file, compiled), compiled)

describe("the language table", () => {
  it("tells test code from source code in every stack it names, by file or by directory", () => {
    const tests = ["src/a.test.ts", "web/b.spec.jsx", "pkg/x_test.go", "app/test_y.py", "lib/z_spec.rb", "Api.Tests/UserTests.cs", "src/test/java/FooTest.java", "tests/integration.rs", "Sources/AppTests.swift"]
    const sources = ["src/a.ts", "pkg/x.go", "app/y.py", "Api/User.cs", "src/main/java/Foo.java", "src/lib.rs", "db/001_init.sql", "scripts/run.sh"]
    for (const file of tests) expect(kindOf(file, compiled), file).toBe("test")
    for (const file of sources) expect(kindOf(file, compiled), file).toBe("source")
  })

  it("counts nothing it has no rule for, nor dependencies, build output or generated code", () => {
    for (const file of ["README.md", "config.yaml", "image.png", "node_modules/a/index.js", "dist/app.js", "obj/Foo.g.cs", "types/index.d.ts", ".opencode/plugins/x.js", "Makefile"]) {
      expect(kindOf(file, compiled), file).toBeNull()
    }
  })

  it("has one entry per extension, so no file is claimed by two languages", () => {
    const extensions = RULES.languages.flatMap(l => l.extensions)
    expect(new Set(extensions).size).toBe(extensions.length)
  })

  it("reads each language's own comment syntax, blocks included", () => {
    expect(kinds("a.ts", "/**\n * doc\n */\nconst a = 1 // trailing\n// note\n")).toEqual(["comment", "comment", "comment", "code", "comment", "blank"])
    expect(kinds("a.py", "#!/usr/bin/env python\n\"\"\"Module.\n\nMore.\"\"\"\nx = 1\n# note\n\"\"\"One line.\"\"\"\ny = 2")).toEqual(["pragma", "comment", "comment", "comment", "code", "comment", "comment", "code"])
    expect(kinds("a.sql", "-- note\nselect 1;\n/* a\n b */")).toEqual(["comment", "code", "comment", "comment"])
    expect(kinds("a.lua", "--[[ block\n]]\n-- line\nx = 1")).toEqual(["comment", "comment", "comment", "code"])
    expect(kinds("a.cs", "#region Setup\nvar a = 1;")).toEqual(["pragma", "code"])
  })

  it("never counts an instruction to a tool as a comment", () => {
    expect(kinds("a.ts", "// eslint-disable-next-line no-console\n// @ts-expect-error")).toEqual(["pragma", "pragma"])
    expect(kinds("a.py", "# noqa: E501\n# type: ignore")).toEqual(["pragma", "pragma"])
  })

  it("lets a project add a language without editing the script", () => {
    const withProject = compileRules([{ name: "elm", extensions: [".elm"], line: ["--"], block: [["{-", "-}"]], tests: ["Tests?\\.elm$"] }])
    expect(kindOf("src/Main.elm", withProject)).toBe("source")
    expect(kindOf("tests/MainTest.elm", withProject)).toBe("test")
    expect(() => compileRules([{ name: "bad", extensions: [".x"], tests: ["("] }])).toThrow(/not a regular expression/)
    expect(() => compileRules({})).toThrow(/must be a list/)
  })
})

describe("the budget", () => {
  const file = (kind, lineKindsList) => ({ path: `f.${kind}`, kind, kinds: lineKindsList, added: new Set(lineKindsList.map((_k, i) => i + 1)) })

  it("passes a change within both budgets", () => {
    const result = evaluate([file("source", ["code", "code", "comment", "comment"])])
    expect(result.violations).toEqual([])
    expect(result.budgets).toEqual({ comments: DEFAULT_LIMITS.commentAllowance, testCode: DEFAULT_LIMITS.testAllowance })
  })

  it("fails too many comments for the code, and names the file", () => {
    const result = evaluate([file("source", ["code", "comment", "comment", "comment"])])
    expect(result.violations.map(v => v.rule)).toEqual(["comment-budget"])
    expect(result.violations[0].detail).toContain("f.source (3)")
  })

  it("fails too much test code for the source it tests, and scales with the source", () => {
    expect(evaluate([file("test", Array(41).fill("code"))]).violations.map(v => v.rule)).toEqual(["test-budget"])
    expect(evaluate([file("source", Array(60).fill("code")), file("test", Array(60).fill("code"))]).violations).toEqual([])
  })

  it("reads the added lines of each file from a zero-context diff", () => {
    const diff = "diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1,0 +2,2 @@\n+x\n+y\n@@ -5 +7 @@\n-z\n+w\ndiff --git a/gone.ts b/gone.ts\n--- a/gone.ts\n+++ /dev/null\n@@ -1 +0,0 @@\n-x\n"
    expect(addedLines(diff)).toEqual(new Map([["a.ts", new Set([2, 3, 7])]]))
  })
})

describe("diff-budget against a repository", () => {
  let root

  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "init.defaultBranch=main", "-c", "core.autocrlf=false", ...args], { cwd: root, encoding: "utf8" })
  const write = (relative, content) => {
    fs.mkdirSync(path.dirname(path.join(root, relative)), { recursive: true })
    fs.writeFileSync(path.join(root, relative), content)
  }
  const runWith = (env, ...argv) => {
    const out = []
    const err = []
    const code = main(argv, { cwd: root, env, out: text => out.push(text), err: text => err.push(text) })
    return { code, out: out.join("\n"), err: err.join("\n") }
  }
  const run = (...argv) => runWith({}, ...argv)

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "diff-budget-"))
    git("init", "-q")
    write("src/app.py", "x = 1\n")
    git("add", "--", "src/app.py")
    git("commit", "-q", "-m", "base")
  })

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  })

  it("exits 0 within budget and 1 over it, counting untracked files too", () => {
    write("src/app.py", "x = 1\ny = 2\n# why\n")
    expect(run("--base", "HEAD").code).toBe(0)
    write("src/new.py", "# one\n# two\n# three\nz = 3\n")
    const over = run("--base", "HEAD")
    expect(over.code).toBe(1)
    expect(over.out).toContain("comment-budget")
  })

  it("reports totals as JSON, and scopes to --paths", () => {
    write("src/app.py", "x = 1\ny = 2\n")
    write("other/noisy.py", "# a\n# b\n# c\n# d\n")
    const json = JSON.parse(run("--base", "HEAD", "--json").out)
    expect(json.totals).toEqual({ sourceCode: 1, testCode: 0, comments: 4 })
    expect(json.violations.map(v => v.rule)).toEqual(["comment-budget"])
    expect(run("--base", "HEAD", "--paths", "src/").code).toBe(0)
  })

  it("takes its limits from kit.json, and refuses a malformed one with exit 2", () => {
    write("src/new.py", "# one\n# two\n# three\nz = 3\n")
    write(".agents/kit.json", JSON.stringify({ diffBudget: { commentAllowance: 5 } }))
    expect(readConfig(root).limits.commentAllowance).toBe(5)
    expect(run("--base", "HEAD").code).toBe(0)
    write(".agents/kit.json", JSON.stringify({ diffBudget: { commentRatio: "lots" } }))
    const bad = run("--base", "HEAD")
    expect(bad.code).toBe(2)
    expect(bad.err).toContain("diffBudget.commentRatio")
  })

  it("takes the base from BASE when --base is absent, as the loop's gate passes it, and never guesses one", () => {
    write("src/new.py", "# one\n# two\n# three\nz = 3\n")
    expect(runWith({ BASE: "HEAD" }).code).toBe(1)
    expect(runWith({ BASE: "no-such-ref" }, "--base", "HEAD").code).toBe(1)
    const none = run()
    expect(none.code).toBe(2)
    expect(none.err).toContain("no base")
  })

  it("exits 2 on a base it cannot resolve, or outside a repository", () => {
    expect(run("--base", "no-such-ref").code).toBe(2)
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), "diff-budget-outside-"))
    try {
      expect(main(["--base", "HEAD"], { cwd: outside, env: {}, out: () => {}, err: () => {} })).toBe(2)
    } finally {
      fs.rmSync(outside, { recursive: true, force: true })
    }
  })
})
