// Every HTML-comment marker the installer patches. The payload files carry
// the same strings; a test asserts the two agree.

const NEUTRAL_MARKER_PREFIX = 'KIT-'

const MARKER_FAMILIES = {
  PLATFORM: ['ARCHIVE'],
  OPTIMISATION: ['MEMORY', 'CODEGRAPH'],
  GUARDRAILS: ['RTK', 'MEMORY', 'HUMANIZER', 'CODEGRAPH', 'SIMPLE-ENGLISH', 'CAVEMAN'],
}

function comment(name) {
  return `<!-- ${name} -->`
}

function pair(family, suffix) {
  return {
    start: comment(`${NEUTRAL_MARKER_PREFIX}${family}-${suffix}-START`),
    end: comment(`${NEUTRAL_MARKER_PREFIX}${family}-${suffix}-END`),
  }
}

export const PLATFORM_MARKERS = Object.fromEntries(
  MARKER_FAMILIES.PLATFORM.map(suffix => [suffix, pair('PLATFORM', suffix)]),
)

export const OPTIMISATION_MARKERS = Object.fromEntries(
  MARKER_FAMILIES.OPTIMISATION.map(suffix => [suffix, pair('OPTIMISATION', suffix)]),
)

export const GUARDRAILS_MARKERS = Object.fromEntries(
  MARKER_FAMILIES.GUARDRAILS.map(suffix => [suffix, pair('GUARDRAILS', suffix)]),
)

// Any marker pair, matched by name so a block never closes on another block's end.
const MARKER_BLOCK = new RegExp(`(<!-- (${NEUTRAL_MARKER_PREFIX}[A-Z0-9-]+)-START -->)[\\s\\S]*?(<!-- \\2-END -->)`, 'g')

/** The text with every marker pair kept and what lies between each pair removed. */
export function stripMarkerBlocks(text) {
  return text.replace(MARKER_BLOCK, (_whole, start, _name, end) => `${start}${end}`)
}

/** Replaces what lies between `start` and `end`; the text is unchanged when either is absent. */
export function replaceBlock(content, start, end, body) {
  if (!content.includes(start) || !content.includes(end)) return content
  const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  // Replacer function, never a replacement string: `$&`, `$'` and `` $` `` in the body stay literal.
  return content.replace(new RegExp(`${escape(start)}[\\s\\S]*?${escape(end)}`), () => `${start}\n${body.trim()}\n${end}`)
}

export function optimisationMarker(suffix, end) {
  return comment(`${NEUTRAL_MARKER_PREFIX}OPTIMISATION-${suffix}-${end}`)
}

export function guardrailsMarker(suffix, end) {
  return comment(`${NEUTRAL_MARKER_PREFIX}GUARDRAILS-${suffix}-${end}`)
}

/** Every neutral marker string, for the completeness test. */
export const ALL_MARKERS = [
  ...Object.values(PLATFORM_MARKERS).flatMap(p => [p.start, p.end]),
  ...Object.values(OPTIMISATION_MARKERS).flatMap(p => [p.start, p.end]),
  ...Object.values(GUARDRAILS_MARKERS).flatMap(p => [p.start, p.end]),
]
