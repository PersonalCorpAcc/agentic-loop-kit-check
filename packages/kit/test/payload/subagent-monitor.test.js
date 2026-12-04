import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { SubagentMonitor } from "../../payload/.opencode/plugins/subagent-monitor.js"

// Feature 007 KIT-11: the plugin ships into every project and runs inside every OpenCode
// session, and nothing tested it.
describe("the subagent monitor plugin", () => {
  let dir
  const statePath = () => path.join(dir, ".opencode", "kit-run.json")
  const flush = () => new Promise((resolve) => { setTimeout(resolve, 30) })
  const state = () => JSON.parse(fs.readFileSync(statePath(), "utf8"))

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-monitor-"))
    fs.mkdirSync(path.join(dir, ".opencode"), { recursive: true })
    fs.mkdirSync(path.join(dir, ".agents"), { recursive: true })
  })

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it("records a child session with its tier's model and task numbers, then marks it done", async () => {
    fs.writeFileSync(path.join(dir, ".agents", "kit.json"), JSON.stringify({ models: { build: "provider/build-model" } }))
    const showToast = vi.fn()
    const monitor = await SubagentMonitor({ directory: dir, client: { tui: { showToast } } })

    await monitor.event({ event: { type: "session.created", properties: { info: { id: "s1", parentID: "root", agent: "engineer.build", title: "1.2, 3 Build it" } } } })
    await flush()
    expect(state().agents.s1).toMatchObject({ agent: "engineer.build", model: "provider/build-model", tasks: ["1.2", "3"], status: "running" })

    await monitor.event({ event: { type: "session.idle", properties: { info: { id: "s1" } } } })
    await flush()
    expect(state().agents.s1.status).toBe("done")
    expect(state().agents.s1.endedAt).not.toBeNull()
    expect(showToast).toHaveBeenCalledOnce()
  })

  it("ignores a top-level session and events that are not about sessions", async () => {
    const monitor = await SubagentMonitor({ directory: dir })
    await monitor.event({ event: { type: "session.created", properties: { info: { id: "root" } } } })
    await monitor.event({ event: { type: "message.updated", properties: { info: { id: "x", parentID: "root" } } } })
    await flush()
    expect(fs.existsSync(statePath())).toBe(false)
  })

  it("marks a run left running by a crash as stale, and prunes it when the next subagent starts", async () => {
    fs.writeFileSync(statePath(), JSON.stringify({ agents: { old: { status: "running" }, finished: { status: "done" } } }))
    const monitor = await SubagentMonitor({ directory: dir })
    await monitor.event({ event: { type: "session.created", properties: { info: { id: "s2", parentID: "root", agent: "x" } } } })
    await flush()
    expect(Object.keys(state().agents).sort()).toEqual(["finished", "s2"])
  })

  it("never throws, whatever the event", async () => {
    const monitor = await SubagentMonitor({ directory: dir, client: { tui: { showToast: () => { throw new Error("boom") } } } })
    await expect(monitor.event({ event: null })).resolves.toBeUndefined()
    await monitor.event({ event: { type: "session.created", properties: { info: { id: "s3", parentID: "p" } } } })
    await expect(monitor.event({ event: { type: "session.idle", properties: { info: { id: "s3" } } } })).resolves.toBeUndefined()
  })
})
