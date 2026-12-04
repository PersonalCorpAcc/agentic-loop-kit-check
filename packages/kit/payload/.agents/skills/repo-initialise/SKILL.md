---
name: repo-initialise
description: Draft a repository's own documents for a person to review, when it joins the factory with few or none: an AGENTS.md map, ARCHITECTURE.md, DESIGN.md and project guardrails. Works on its own branch and ends in a pull request; never overwrites what the repository already has. Part of the optional onboarding set; the loop never calls it. Invoked by the /repo-initialise command.
license: MIT
metadata:
  command: "true"
---

# Repo initialise

A repository's knowledge is the repository's: how it is built, what its boundaries are, what an agent must never do in it. The factory's agents read it from the repository's `AGENTS.md` and the documents it routes to. This skill drafts those documents for a repository that has few or none, and a person decides what is merged. Nothing here is the factory's own rule; everything you write must come from this repository's code, configuration and history.

## Step 0: Work on a branch of your own

1. Stop if the working tree has uncommitted changes, and say so: a draft must not be mixed with somebody's work in progress.
2. Create a branch `onboard/<YYYY-MM-DD>` from the current HEAD and switch to it. Never commit to the default branch, a stage branch or a release branch.

## Step 1: Ask once

Call the `question` tool with these questions in a single batch:

```json
{
  "questions": [
    { "header": "Type", "question": "What type of project is this?", "options": [
      { "label": "brownfield", "description": "An existing codebase: draft the documents from its code." },
      { "label": "greenfield", "description": "Little or no code yet: draft only the AGENTS.md map." } ] },
    { "header": "History", "question": "Record the project's history as an archived OpenSpec change?", "options": [
      { "label": "Yes", "description": "Summarise existing docs, changelogs and decisions." },
      { "label": "No", "description": "Skip." } ] },
    { "header": "Architecture", "question": "Draft ARCHITECTURE.md from the codebase?", "options": [
      { "label": "Yes", "description": "Structure, boundaries and data flow, from the code." },
      { "label": "No", "description": "Skip." } ] },
    { "header": "Design", "question": "Draft DESIGN.md from the design system?", "options": [
      { "label": "Yes", "description": "Tokens and components, for a repository with a user interface." },
      { "label": "No", "description": "Skip." } ] },
    { "header": "Guardrails", "question": "Draft the project's guardrails from its documents and code?", "options": [
      { "label": "Yes", "description": "Negative, evidence-based rules an agent must follow here." },
      { "label": "No", "description": "Skip." } ] }
  ]
}
```

Greenfield skips architecture, design and guardrails whatever the answers: there is no code to draft them from.

## Step 2: Draft

Load `.opencode/source-roots.json` when present and read only those roots plus this repository's documents and configuration. For every document below the rule is the same: **a document that exists is the repository's; amend it where it is wrong or missing something, keep everything a person wrote, and never replace or delete it.** The pull request shows the person each change.

1. **History** (if Yes): `openspec new change "project-history"`, write its `proposal.md` (what the project is, decisions already made, known constraints and debt, current state), then `openspec archive "project-history" -y`.
2. **Architecture** (if Yes): load the `make-architecture` skill and follow it.
3. **Design** (if Yes): load the `make-design` skill and follow it.
4. **Guardrails** (if Yes): load the `make-guardrails` skill and follow it.
5. **The AGENTS.md map** (always). An agent reads `AGENTS.md` first, so it must be short and point onwards, not explain: at most about 150 lines. It holds what an agent cannot work out from the code and where to read the rest:
   - what the repository is, in two or three sentences;
   - how to install, build, test and lint it, as the exact commands;
   - where the rest lives: `ARCHITECTURE.md`, `DESIGN.md`, the guardrails skill, other docs, each with one line on when to read it;
   - anything non-standard an agent would get wrong, with where it applies.
   Do not restate what a linked document says, and do not add rules the tooling already enforces. When `AGENTS.md` exists, add only the routes it lacks to the documents drafted above.

## Step 3: Propose

1. Commit each document on its own, naming it: `onboard: draft ARCHITECTURE.md`. Stage only the files this skill wrote, each named on its own.
2. Push the branch and open a pull request into the default branch with the forge's command-line tool when one is configured (`gh`, `az repos`, `glab`); otherwise tell the person the branch name and that the pull request is theirs to open.
3. Title it `Onboarding: draft repository documents`. In its body, list each document drafted or amended, and for each what a person must check: facts inferred from code rather than read from a document, and any rule a team may not want.

## Step 4: Report

Report the branch, the pull request (or that it is the person's to open), and the documents drafted. Then tell the person: nothing reaches the factory's agents until this pull request is reviewed and merged.

## Scope

Write only `AGENTS.md`, `ARCHITECTURE.md`, `DESIGN.md`, `openspec/` and `.agents/skills/guardrails-project/`, on the onboarding branch. Never change source code, never commit to a protected branch, never delete a file.
