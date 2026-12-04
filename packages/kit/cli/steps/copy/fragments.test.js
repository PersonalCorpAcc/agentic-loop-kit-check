// Feature 004, FR-032: every forge fragment makes the same guarantees. The
// matrix comes from the tables commands.js patches with, so adding a forge
// value without compliant fragments fails here.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import { spawnSync } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { FRAGMENT_SLOTS } from './commands.js'
import { fencedBlocks } from '../../../test/support/plan-run-static.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ARCHIVE_SKILL = fs.readFileSync(path.resolve(__dirname, '../../../payload/.agents/skills/plan-archive/SKILL.md'), 'utf-8')
const IMPLEMENT_SKILL = fs.readFileSync(path.resolve(__dirname, '../../../payload/.agents/skills/plan-implement/SKILL.md'), 'utf-8')

const BRANCH_TEMPLATE = IMPLEMENT_SKILL.match(/Create `(feature\/\{[a-z-]+\})`/)?.[1]
const SNIPPET_MARKER = '# resolve org/project/repo from origin'

const cases = Object.entries(FRAGMENT_SLOTS).flatMap(([slot, byForge]) =>
  Object.entries(byForge).map(([forge, text]) => [slot, forge, text]))

describe('fragment parity matrix', () => {
  it('reads the branch template from the implement skill', () => {
    expect(BRANCH_TEMPLATE).toBe('feature/{change-slug}')
  })

  it.each(cases)('%s/%s never stages the whole working tree', (_slot, _forge, text) => {
    expect(text).not.toMatch(/git add (-A|\.)(\s|$)/)
  })

  it.each(cases)('%s/%s hard-codes no default branch name', (_slot, _forge, text) => {
    expect(text).not.toMatch(/--target-branch main\b|--base main\b|refs\/heads\/main\b|switch main\b|--target-branch "main"/)
  })

  it.each(cases.filter(([slot]) => slot === 'ops-ship'))('%s/%s defines DEFAULT_BRANCH when it uses it', (_slot, _forge, text) => {
    if (text.includes('$DEFAULT_BRANCH')) expect(text).toMatch(/DEFAULT_BRANCH=/)
  })

  it('archive fragments rely on the host skill defining DEFAULT_BRANCH before the marker', () => {
    const before = ARCHIVE_SKILL.slice(0, ARCHIVE_SKILL.indexOf('<!-- KIT-PLATFORM-ARCHIVE-START -->'))
    expect(before).toMatch(/DEFAULT_BRANCH=/)
  })

  it.each(cases)('%s/%s uses one branch template', (_slot, _forge, text) => {
    for (const m of text.matchAll(/feature\/\{[^}]+\}/g)) expect(m[0]).toBe(BRANCH_TEMPLATE)
  })

  it.each(cases.filter(([, forge]) => forge === 'azure'))('%s/%s resolves org, project and repo from the remote and passes them explicitly', (_slot, _forge, text) => {
    const azBlocks = fencedBlocks(text).filter(b => /\baz (repos|boards|devops)\b/.test(b.body))
    expect(azBlocks.length).toBeGreaterThan(0)
    expect(text).toContain(SNIPPET_MARKER)
    expect(text).not.toMatch(/\{org\}|\{project\}|\{repo\}/)
    for (const b of fencedBlocks(text)) expect(b.body).not.toMatch(/az devops configure --defaults/)
    for (const b of azBlocks) {
      expect(b.body, b.body).toMatch(/--organization/)
      // `az repos pr work-item add` is addressed by pull request id and takes no project.
      if (!/az repos pr work-item/.test(b.body)) expect(b.body, b.body).toMatch(/--project|project=/)
    }
  })
})

// Feature 007 T187 (03 G4): the parser rejected the URL Azure's Clone button gives, and no test ran it.
const hasBash = spawnSync('bash', ['-c', 'command -v sed'], { encoding: 'utf8' }).status === 0
describe.skipIf(!hasBash)('the Azure DevOps remote parser, run', () => {
  const snippet = fencedBlocks(FRAGMENT_SLOTS.archive.azure).find(b => b.body.includes(SNIPPET_MARKER)).body
  // From a file: Windows's argument quoting would eat the snippet's backslashes on `bash -c`.
  const script = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'az-remote-')), 'parse.sh')
  fs.writeFileSync(script, `git() { printf '%s\\n' "$FAKE_ORIGIN"; }\n${snippet}\nprintf '%s|%s|%s|%s' "$AZ_ORG" "$AZ_PROJECT" "$AZ_REPO" "$AZ_ORG_URL"\n`)
  const parse = origin => spawnSync('bash', [script], { encoding: 'utf8', env: { ...process.env, FAKE_ORIGIN: origin } })

  it.each([
    ['https://dev.azure.com/acme/Shop/_git/web', 'acme|Shop|web'],
    ['https://acme@dev.azure.com/acme/Shop/_git/web', 'acme|Shop|web'],
    ['https://acme@dev.azure.com/acme/My%20Project/_git/My%20Repo', 'acme|My Project|My Repo'],
    ['https://acme.visualstudio.com/Shop/_git/web', 'acme|Shop|web'],
    ['https://acme.visualstudio.com/DefaultCollection/Shop/_git/web', 'acme|Shop|web'],
    ['git@ssh.dev.azure.com:v3/acme/Shop/web', 'acme|Shop|web'],
    ['acme@vs-ssh.visualstudio.com:v3/acme/Shop/web', 'acme|Shop|web'],
  ])('reads %s', (origin, expected) => {
    const result = parse(origin)
    expect(result.status, result.stderr).toBe(0)
    const org = expected.split('|')[0]
    expect(result.stdout).toBe(`${expected}|https://dev.azure.com/${org}`)
  })

  it('stops on a remote that is not Azure DevOps, naming it', () => {
    const result = parse('https://github.com/acme/web.git')
    expect(result.status).toBe(1)
    expect(result.stdout).toContain('Unrecognised Azure DevOps remote: https://github.com/acme/web.git')
  })
})
