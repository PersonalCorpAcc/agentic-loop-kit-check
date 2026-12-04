// The live K1 run of 04/12/2026 (OpenCode 2.0.26): a fresh install has fullstack-engineer and no
// specialist, plan-propose told the model to leave a task blank when no specialist matched, and
// plan-implement stops on a blank annotation without substituting a worker. So an unattended run
// stopped at implement, or did not, by the model's reading. plan-propose now annotates the
// fallback, and leaves a task blank only when there is no engineer at all; plan-implement still
// never substitutes one on its own.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SKILLS = path.resolve(__dirname, '../../payload/.agents/skills')
const read = name => fs.readFileSync(path.join(SKILLS, name, 'SKILL.md'), 'utf-8').replaceAll('\r\n', '\n')

describe('the worker a task is given when no specialist matches', () => {
  it('is the fallback engineer, named by plan-propose, never left blank while one exists', () => {
    const propose = read('plan-propose')
    expect(propose).toMatch(/If no specialist matches a task, annotate it with `fullstack-engineer`, the fallback/)
    expect(propose).toMatch(/leave the agent field blank only when `\.opencode\/agents\/` holds no engineer at all/)
    expect(propose).not.toMatch(/If no specialist matches a task, leave the agent field blank/)
  })

  it('is never substituted by plan-implement, which reports a blank one instead', () => {
    const implement = read('plan-implement')
    expect(implement).toMatch(/If any task has a blank agent annotation[^.]*stop the APPLY stage/)
    expect(implement).toMatch(/Do not replace the worker with `fullstack-engineer`, `general`, or the lead session\./)
  })
})
