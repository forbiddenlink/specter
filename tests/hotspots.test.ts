/**
 * Hotspots Formatter Tests
 *
 * analyzeHotspots is git-coupled; formatHotspots is a pure renderer over
 * a HotspotsResult.
 */

import { describe, expect, it } from 'vitest'
import {
  formatHotspots,
  type Hotspot,
  type HotspotsResult,
  normalizeToPercentile,
} from '../src/hotspots.js'

function hotspot(overrides: Partial<Hotspot> = {}): Hotspot {
  return {
    file: 'src/danger.ts',
    rawComplexity: 42,
    commits: 7,
    complexity: 90,
    churn: 80,
    churnRate: 3,
    hotspotScore: 85,
    priority: 'critical',
    lastModified: new Date('2020-01-01'),
    topContributors: ['alice', 'bob'],
    ...overrides,
  }
}

function result(overrides: Partial<HotspotsResult> = {}): HotspotsResult {
  const hs = overrides.hotspots ?? [hotspot()]
  return {
    hotspots: hs,
    summary: { criticalCount: 1, highCount: 0 },
    quadrants: {
      highComplexityHighChurn: hs,
      highComplexityLowChurn: [],
      lowComplexityHighChurn: [],
      lowComplexityLowChurn: [],
    },
    timeRange: {
      since: new Date('2020-01-01'),
      until: new Date('2020-02-01'),
      weeks: 4,
    },
    ...overrides,
  }
}

describe('formatHotspots', () => {
  it('lists each file with its real complexity and commit count', () => {
    const out = formatHotspots(result())
    expect(out).toContain('85/100  src/danger.ts')
    expect(out).toContain('total complexity 42, 7 commits, by alice, bob')
  })

  it('gives no invented effort numbers', () => {
    expect(formatHotspots(result())).not.toMatch(/hours|ROI|sprint/i)
  })

  it('says so when nothing changed', () => {
    expect(formatHotspots(result({ hotspots: [] }))).toContain('No complex file changed')
  })
})

describe('normalizeToPercentile', () => {
  it('keeps an unchanged file at zero even when most files are unchanged', () => {
    expect(normalizeToPercentile([0, 0, 0, 0, 5], 0)).toBe(0)
  })

  it('ranks among the changed files only', () => {
    expect(normalizeToPercentile([0, 0, 1, 2, 3, 4], 2)).toBe(50)
    expect(normalizeToPercentile([0, 0, 1, 2, 3, 4], 4)).toBe(100)
  })
})
