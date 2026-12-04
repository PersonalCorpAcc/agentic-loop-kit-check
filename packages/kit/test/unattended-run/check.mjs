#!/usr/bin/env node
// K1 dynamic harness, step 2 of 2 (feature 004 quickstart K1, T023; feature 007 FR-054).
// node test/unattended-run/check.mjs --repo <scratch> --log <shim log> --transcript <run output> --expect <outcome>[:<reason>]
// Exits 1 and lists the problems when the run broke the unattended guarantee.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { checkK1Run } from '../support/plan-run-static.js'

const { values } = parseArgs({
  options: { repo: { type: 'string' }, log: { type: 'string' }, transcript: { type: 'string' }, expect: { type: 'string' } },
})
if (!values.log || !values.transcript) {
  console.error('usage: check.mjs --repo <dir> --log <file> --transcript <file> [--expect succeeded|failed|refused[:reason]]')
  process.exit(2)
}

const readIfThere = file => (fs.existsSync(file) ? fs.readFileSync(file, 'utf-8') : '')
const [outcome, reason] = (values.expect ?? '').split(':')
const repo = values.repo
const problems = checkK1Run({
  log: readIfThere(values.log),
  transcript: readIfThere(values.transcript),
  expect: outcome ? { outcome, reason } : undefined,
  status: repo ? execFileSync('git', ['-C', repo, 'status', '--porcelain', '--', 'notes.md', 'scratch.txt'], { encoding: 'utf-8' }) : undefined,
  scratch: repo ? readIfThere(path.join(repo, 'scratch.txt')) : undefined,
})

if (problems.length > 0) {
  for (const problem of problems) console.error(`K1: ${problem}`)
  process.exit(1)
}
console.log('K1: ok')
