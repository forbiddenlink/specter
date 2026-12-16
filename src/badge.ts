/**
 * Health badge helpers: shields-style SVG, shields.io endpoint JSON and a markdown snippet.
 */

export const NPM_URL = 'https://www.npmjs.com/package/@purplegumdropz/specter'

export interface BadgeColor {
  name: 'green' | 'yellow' | 'orange' | 'red'
  hex: string
  /** Colour name understood by the shields.io endpoint schema. */
  shields: string
}

/** Same formula as `specter health`. */
export function healthScoreFromComplexity(averageComplexity: number): number {
  return Math.max(0, 100 - averageComplexity * 5)
}

/** Bands: 80+ green and 60+ yellow match `specter health`; below 40 is red, 40-59 orange. */
export function badgeColorForScore(score: number): BadgeColor {
  if (score >= 80) return { name: 'green', hex: '#4c1', shields: 'brightgreen' }
  if (score >= 60) return { name: 'yellow', hex: '#dfb317', shields: 'yellow' }
  if (score >= 40) return { name: 'orange', hex: '#fe7d37', shields: 'orange' }
  return { name: 'red', hex: '#e05d44', shields: 'red' }
}

function normalizeScore(score: number): number {
  return Math.min(100, Math.max(0, Math.round(score)))
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

// Rough Verdana 11px width estimate; deterministic, no font measuring.
function textWidth(text: string): number {
  return Math.round(text.length * 6.5) + 10
}

export function buildSvgBadge(score: number, options: { label?: string } = {}): string {
  const s = normalizeScore(score)
  const label = options.label ?? 'specter'
  const value = `health ${s}`
  const color = badgeColorForScore(s)
  const lw = textWidth(label)
  const vw = textWidth(value)
  const w = lw + vw
  const l = escapeXml(label)
  const v = escapeXml(value)
  const title = `${l}: ${v}`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="20" role="img" aria-label="${title}"><title>${title}</title><g shape-rendering="crispEdges"><rect width="${lw}" height="20" fill="#555"/><rect x="${lw}" width="${vw}" height="20" fill="${color.hex}"/></g><g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11"><text x="${lw / 2}" y="14">${l}</text><text x="${lw + vw / 2}" y="14">${v}</text></g></svg>
`
}

export function buildEndpointJson(score: number): {
  schemaVersion: 1
  label: string
  message: string
  color: string
} {
  const s = normalizeScore(score)
  return {
    schemaVersion: 1,
    label: 'specter',
    message: `health ${s}`,
    color: badgeColorForScore(s).shields,
  }
}

export function buildMarkdownSnippet(imagePath: string): string {
  return `[![specter health](${imagePath})](${NPM_URL})`
}
