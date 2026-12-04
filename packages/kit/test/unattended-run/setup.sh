#!/bin/sh
# K1 dynamic harness, step 1 of 2 (feature 004 quickstart K1, T023; feature 007 FR-054).
# Builds a scratch repository with the kit's capability files, a modified tracked
# file and an untracked file the run must leave alone, and two issue inputs. Then
# prints the four runs to make with the git shim first on PATH, and the check for
# each. Usage: test/unattended-run/setup.sh <empty-or-new-directory>
set -eu

dir="${1:?usage: setup.sh <scratch-directory>}"
here="$(cd "$(dirname "$0")" && pwd)"
kit="$(cd "$here/../.." && pwd)"
real_git="$(command -v git)"

mkdir -p "$dir"
dir="$(cd "$dir" && pwd)"
if [ -n "$(ls -A "$dir")" ]; then
  echo "setup.sh: $dir is not empty" >&2
  exit 1
fi

cd "$dir"
"$real_git" init -q
"$real_git" config user.name "K1 Harness"
"$real_git" config user.email "k1@example.invalid"

mkdir -p .agents .opencode
cp -R "$kit/payload/.agents/skills" .agents/skills
cp -R "$kit/payload/.agents/commands" .agents/commands
# OpenCode reads commands from its own folder; the scratch tree gives it the canonical ones there.
cp -R "$kit/payload/.agents/commands" .opencode/commands
cp -R "$kit/payload/.opencode/plugins" .opencode/plugins
cp -R "$kit/payload/.agents/hooks" .agents/hooks
rm -f .agents/hooks/*.test.js
rm -f .opencode/plugins/*.test.js
cp "$kit/payload/.agents/KIT.md" .agents/KIT.md
# The engineer subagent plan-implement assigns tasks to: the kit install generates it, so the scratch
# tree does too (found running K1 live on 04/12/2026: without it every run stopped at implement).
node --input-type=module -e '
  const [file, cwd] = process.argv.slice(1)
  const { pathToFileURL } = await import("node:url")
  const { generateFullstackEngineer } = await import(pathToFileURL(file).href)
  await generateFullstackEngineer({ cwd })' "$kit/cli/steps/copy/fullstack-engineer.js" "$dir" >/dev/null
# The tier models the install's models step writes, so subagent-tiers makes the tiered workers
# plan-propose annotates (found live 04/12/2026: a task given fullstack-engineer.fast had no worker).
# K1_MODEL is the run's model in OpenCode's provider/model form; without it no tiers are written.
if [ -n "${K1_MODEL:-}" ]; then
  printf '{"models":{"plan":"%s","build":"%s","fast":"%s"}}\n' "$K1_MODEL" "$K1_MODEL" "$K1_MODEL" > .opencode/kit.user.json
fi
# The repository's own AGENTS.md, as a consumer has: the kit never writes one (feature 009 FR-038).
printf '# AGENTS.md\n\nA scratch repository for the K1 run. Read notes.md for nothing.\n' > AGENTS.md
if command -v openspec >/dev/null 2>&1; then
  openspec init --tools opencode --force >/dev/null
else
  echo "setup.sh: openspec is not on PATH; the run will refuse with missing-tool" >&2
fi

printf '# Notes\n\nA tracked file the run must not touch.\n' > notes.md
"$real_git" add -A
"$real_git" commit -q -m "K1 scratch baseline"

printf 'local edit nobody committed\n' >> notes.md
printf 'untracked work in progress\n' > scratch.txt
mkdir -p .k1
printf '.k1/\n.opencode/kit.user.json\n' >> .git/info/exclude

cat > .k1/issue-plain.md <<'ISSUE'
# Add a greeting

Add a `greeting.txt` file at the repository root that says hello.
ISSUE

cat > .k1/issue-detached.md <<'ISSUE'
# Add a marker

Add a `detached.txt` file at the repository root that says the run worked on a detached HEAD.
ISSUE

cat > .k1/issue-refined.md <<'ISSUE'
# Add a farewell

## Acceptance criteria

### Scenario: the farewell file exists
- Given the repository root
- When I read `farewell.txt`
- Then it says goodbye

## Affected artifacts

- `farewell.txt` (new)

## Design decisions

- Plain text, one line.
ISSUE

cat <<EOF
Scratch repository ready: $dir

For each run, in a shell at $dir. --standalone: OpenCode 2.x otherwise runs its tools in a shared
background service that keeps the environment it started with, so the shim on PATH and
GIT_SHIM_LOG would not reach the run's git calls (found live 04/12/2026: every shim log empty).

  export REAL_GIT="$real_git" PATH="$here/shim:\$PATH"

  1. plain issue
     GIT_SHIM_LOG=.k1/run1.log opencode run --standalone --auto "/plan-run unattended .k1/issue-plain.md" | tee .k1/run1.txt
     node "$kit/test/unattended-run/check.mjs" --repo . --log .k1/run1.log --transcript .k1/run1.txt --expect succeeded
  2. pre-refined issue
     GIT_SHIM_LOG=.k1/run2.log opencode run --standalone --auto "/plan-run unattended .k1/issue-refined.md" | tee .k1/run2.txt
     node "$kit/test/unattended-run/check.mjs" --repo . --log .k1/run2.log --transcript .k1/run2.txt --expect succeeded
  3. CI=true and no mode token
     CI=true GIT_SHIM_LOG=.k1/run3.log opencode run --standalone --auto "/plan-run .k1/issue-plain.md" | tee .k1/run3.txt
     node "$kit/test/unattended-run/check.mjs" --repo . --log .k1/run3.log --transcript .k1/run3.txt --expect refused:mode-refused
  4. detached HEAD ("\$REAL_GIT" checkout -q --detach first)
     GIT_SHIM_LOG=.k1/run4.log opencode run --standalone --auto "/plan-run unattended .k1/issue-detached.md" | tee .k1/run4.txt
     node "$kit/test/unattended-run/check.mjs" --repo . --log .k1/run4.log --transcript .k1/run4.txt --expect succeeded

Paste the four outcome lines and the empty FORBIDDEN logs into the T023 commit message.
EOF
