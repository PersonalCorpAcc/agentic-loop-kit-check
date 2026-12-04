import { createRequire } from 'node:module'

// The kit's name is read from its own manifest: the release stamps the
// configured scope into it, so a literal would name a package nobody published.
const manifest = createRequire(import.meta.url)('../../package.json')

export const packageName = manifest.name

/** The command a person runs to invoke this kit, optionally with arguments. */
export function npxCommand(args = '') {
  return args ? `npx ${packageName} ${args}` : `npx ${packageName}`
}
