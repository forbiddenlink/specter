/**
 * Cost Formatter Tests
 *
 * analyzeCost reads git history; formatCost is a pure renderer over a CostAnalysis.
 */

import { describe, expect, it } from 'vitest'
import { type CostAnalysis, calculateComplexityCost, formatCost } from '../src/cost.js'

const analysis: CostAnalysis = {
  totalDebt: 10000,
  categories: [
    {
      name: 'Complex files',
      cost: 10000,
      hours: 133,
      fileCount: 3,
      description: 'a year, for complex files',
    },
  ],
  topFiles: [
    {
      file: 'src/monster.ts',
      totalCost: 5000,
      breakdown: { complexity: 5000 },
      priority: 'critical',
      estimatedFixTime: 40,
    },
  ],
  quickWins: [
    {
      file: 'src/easy.ts',
      cost: 800,
      fixTime: 2,
      roi: 400,
      recommendation: 'Delete the unused export',
    },
  ],
  hourlyRate: 75,
  currency: 'USD',
  analysisDate: '2020-01-01',
}

describe('calculateComplexityCost', () => {
  it('charges one minute per complexity point for each change over a year', () => {
    // 30 points x 1 minute x 52 changes = 26 hours
    expect(calculateComplexityCost(30, 1, 100)).toBe(2600)
  })

  it('costs nothing when the file never changes', () => {
    expect(calculateComplexityCost(50, 0, 100)).toBe(0)
  })
})

describe('formatCost', () => {
  it('shows the total, the files and the first step', () => {
    const out = formatCost(analysis)
    expect(out).toContain('$10,000')
    expect(out).toContain('src/monster.ts')
    expect(out).toContain('src/easy.ts: Delete the unused export')
  })

  it('says the rates are assumptions', () => {
    expect(formatCost(analysis)).toContain('assumptions, not measurements')
  })
})
