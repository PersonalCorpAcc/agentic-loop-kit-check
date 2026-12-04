import fse from "fs-extra"
import path from "path"
import { fileURLToPath } from "url"
import { copyContent, recordManagedContent, removeRetiredPaths } from "../../lib/copy.js"
import { header, info, success, warn } from "../../lib/exec.js"
import { StepError } from "../../lib/errors.js"
import { mergeIgnoreLines, projectDir } from "../../lib/paths.js"
import { patchArchiveCommand } from "./commands.js"
import { installSkills, recordInstalledSkills } from "./skills.js"
import { writeClaudeSettings } from "../engines/claude-settings.js"
import { writeEngineAdapters } from "../engines/engine-adapters.js"
import { generateFullstackEngineer, removeLegacyStartupDirectives } from "./fullstack-engineer.js"
import { patchOpencodeJson, patchOpencodePackage } from "../engines/opencode-json.js"
import { reportStrict } from "../config/strict.js"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const CONTENT_DIR = path.resolve(__dirname, "../../../payload")

export async function copyContentStep(platform, ctx = {}) {
  header("Step 5, Copying the kit's files")

  // The project is passed in (feature 007 T188, T214).
  const dest = projectDir(ctx.cwd)

  // Support both old single-string platform and new { backlogPlatform, repoPlatform }
  const backlogPlatform = typeof platform === 'object' ? platform.backlogPlatform : platform
  const repoPlatform = typeof platform === 'object' ? platform.repoPlatform : platform

  try {
    await copyContent(CONTENT_DIR, dest, platform, ctx)
    if (ctx.updateMode) {
      const retired = await removeRetiredPaths(dest)
      for (const removed of retired.removed) info(`Removed ${removed}: the kit no longer ships it`)
      for (const kept of retired.preserved) warn(`Kept ${kept.path}: the kit no longer ships it, but ${kept.why === "changed" ? "this project changed it" : "nothing records what the kit wrote"}. Delete it by hand when it is not needed.`)
    }

    // .gitignore is stripped by npm during publish, so the source file is _gitignore.
    // Also, fse.copy with overwrite:false won't overwrite an existing .gitignore,
    // so merge manually to preserve both opencode's defaults and our additions.
    // What only OpenCode reads goes only where OpenCode is chosen (deep review R1).
    const engines = Array.isArray(ctx.engines) ? ctx.engines : ["opencode", "claude"]
    const opencode = engines.includes("opencode")
    const srcGitignore = path.join(CONTENT_DIR, ".opencode", "_gitignore")
    const destGitignore = path.join(dest, ".opencode", ".gitignore")
    if (opencode && await fse.pathExists(srcGitignore)) {
      const srcLines = (await fse.readFile(srcGitignore, "utf-8")).split("\n").map(l => l.trim()).filter(Boolean)
      const destLines = (await fse.pathExists(destGitignore))
        ? (await fse.readFile(destGitignore, "utf-8")).split("\n").map(l => l.trim()).filter(Boolean)
        : []
      const merged = mergeIgnoreLines(destLines, srcLines)
      await fse.writeFile(destGitignore, `${merged.join("\n")}\n`, "utf-8")
    }

    // Remove the _gitignore template from dest: it was only needed for the merge above.
    const destGitignoreTemplate = path.join(dest, ".opencode", "_gitignore")
    if (await fse.pathExists(destGitignoreTemplate)) {
      await fse.remove(destGitignoreTemplate)
    }

    const rootsFile = path.join(dest, ".opencode", "source-roots.json")
    if (opencode && (!ctx.updateMode || !await fse.pathExists(rootsFile))) {
      await fse.writeJson(
        rootsFile,
        {
          mode: ctx.sourceMode || "current",
          // An empty array is truthy, so `|| [dest]` never kicked in and reruns
          // wrote `roots: []`, leaving agents with no source scope.
          roots: ctx.sourceRoots?.length ? ctx.sourceRoots : [dest],
        },
        { spaces: 2 },
      )
    }

    if (opencode) {
      await patchOpencodeJson(dest)
      await reportStrict(dest)
      await patchOpencodePackage(dest)
    }
    const installed = ctx.skipSkills
      ? { written: [], preserved: [] }
      : await installSkills({
          forceOverwrite: ctx.forceOverwrite,
          updateMode: ctx.updateMode,
          onboarding: ctx.onboarding,
          cwd: dest,
        })
    // Patches plan-archive's SKILL.md, so it runs after installSkills has copied it.
    await patchArchiveCommand({ backlogPlatform, repoPlatform }, dest)
    await recordInstalledSkills(installed.written, dest)
    await writeEngineAdapters(dest, engines)
    if (engines.includes("claude")) await writeClaudeSettings(dest)
    if (installed.preserved.length > 0) {
      warn(`Kept ${installed.preserved.length} skill(s) the kit did not refresh: ${installed.preserved.map((p) => p.name).join(", ")}. Delete one and run update to take the shipped version.`)
    }
    if (opencode) {
      await generateFullstackEngineer({ cwd: dest, updateMode: ctx.updateMode })
      await removeLegacyStartupDirectives({ cwd: dest })
    }
    await recordManagedContent(CONTENT_DIR, dest, { updateMode: ctx.updateMode })
    success("Files copied to project root")
  } catch (err) {
    throw new StepError(`Failed to copy content: ${err.message}`, { cause: err })
  }
}
