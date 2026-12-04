import { beforeEach, describe, expect, it, vi } from "vitest"
import os from "node:os"
import path from "node:path"

vi.mock("execa")
vi.mock("../../lib/exec.js")
vi.mock("../engines/engine-adapters.js")

import { execa } from "execa"
import { commandExists } from "../../lib/exec.js"
import { writeEngineAdapters } from "../engines/engine-adapters.js"
import { initOpenspec } from "./index.js"

const initOpenSpecMock = vi.mocked(execa)
const installOpenSpecMock = vi.mocked(execa)

const installFails = () => installOpenSpecMock.mockRejectedValueOnce({ exitCode: 1 })
const installSuccess = () => installOpenSpecMock.mockResolvedValueOnce(/** @type {any} */ ({ exitCode: 0 }))
const initSuccess = () => initOpenSpecMock.mockResolvedValueOnce(/** @type {any} */ ({ exitCode: 0 }))
const initFails = () => initOpenSpecMock.mockRejectedValueOnce({ exitCode: 1 })
const checkFails = () => vi.mocked(commandExists).mockResolvedValueOnce(false)
const checkSuccess = () => vi.mocked(commandExists).mockResolvedValueOnce(true)

// A project that does not exist: the step must name it to every command and touch nothing else.
const PROJECT = path.join(os.tmpdir(), "kit-openspec-no-such-project")

describe("initOpenspec()", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("installs and initializes when openspec is initially unavailable", async () => {
    checkFails()
    installSuccess()
    checkSuccess()
    initSuccess()

    const result = await initOpenspec({ cwd: PROJECT })

    expect(result.available).toBe(true)
    expect(result.initialized).toBe(true)

    expect(installOpenSpecMock).toHaveBeenCalledWith(
      "npm",
      ["install", "@fission-ai/openspec", "--global"],
      expect.objectContaining({
        cwd: PROJECT,
        stdio: "pipe",
        reject: false,
      }),
    )

    expect(initOpenSpecMock).toHaveBeenCalledWith(
      "npx",
      ["@fission-ai/openspec", "init", "--tools", "opencode", "--force"],
      expect.objectContaining({
        cwd: PROJECT,
        reject: false,
      }),
    )
    // The openspec-* skills it moved into .agents/skills get their engine adapters (KIT-05).
    expect(vi.mocked(writeEngineAdapters)).toHaveBeenCalledTimes(1)
    expect(vi.mocked(writeEngineAdapters)).toHaveBeenCalledWith(PROJECT)
  })

  it("fails if openspec remains unavailable after install", async () => {
    checkFails()
    installFails()
    checkFails()

    const result = await initOpenspec({ cwd: PROJECT })

    expect(result.available).toBe(false)
    expect(result.initialized).toBe(false)
  })

  it("fails if openspec init command exits non-zero", async () => {
    checkFails()
    checkSuccess()
    installSuccess()
    initFails()

    const result = await initOpenspec({ cwd: PROJECT })

    expect(result.available).toBe(true)
    expect(result.initialized).toBe(false)
    expect(vi.mocked(writeEngineAdapters)).not.toHaveBeenCalled()
  })
})
