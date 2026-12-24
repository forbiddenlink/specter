/**
 * Tech Debt Cost Analysis
 *
 * Estimates technical debt in dollar terms based on:
 * - Complexity hotspots (time to understand/modify)
 * - Dead code (wasted maintenance)
 * - Circular dependencies (refactoring cost)
 */

import { type CyclesResult, detectCycles } from './cycles.js'
import type { KnowledgeGraph } from './graph/types.js'
import { analyzeHotspots, type HotspotsResult } from './hotspots.js'
import { execute as findDeadCode } from './tools/get-dead-code.js'

export interface DebtCategory {
  name: string
  cost: number
  hours: number
  fileCount: number
  description: string
}

export interface CostlyFile {
  file: string
  totalCost: number
  breakdown: {
    complexity?: number
    deadCode?: number
    cycles?: number
  }
  priority: 'critical' | 'high' | 'medium' | 'low'
  estimatedFixTime: number
}

export interface QuickWin {
  file: string
  cost: number
  fixTime: number
  roi: number
  recommendation: string
}

export interface CostAnalysis {
  totalDebt: number
  categories: DebtCategory[]
  topFiles: CostlyFile[]
  quickWins: QuickWin[]
  hourlyRate: number
  currency: string
  analysisDate: string
}

export interface CostOptions {
  hourlyRate?: number
  currency?: string
  includeDeadCode?: boolean
}

const DEFAULT_HOURLY_RATE = 75
const DEFAULT_CURRENCY = 'USD'

/** Extra reading time per change for each point of complexity */
const MINUTES_PER_COMPLEXITY_POINT = 1
/** Yearly upkeep for each export nothing imports */
const MINUTES_PER_UNUSED_EXPORT = 10

/**
 * Yearly cost of changing a complex file as often as it changes now
 */
export function calculateComplexityCost(
  complexity: number,
  changesPerWeek: number,
  hourlyRate: number
): number {
  const hours = (complexity * MINUTES_PER_COMPLEXITY_POINT * changesPerWeek * 52) / 60
  return Math.round(hours * hourlyRate)
}

/**
 * Calculate cycle refactoring cost
 */
function calculateCycleCost(cycleLength: number, hourlyRate: number): number {
  let hours: number
  if (cycleLength <= 3) {
    hours = 4
  } else if (cycleLength <= 5) {
    hours = 12
  } else {
    hours = 40
  }

  return hours * hourlyRate
}

/**
 * Analyze tech debt and estimate costs
 */
export async function analyzeCost(
  rootDir: string,
  graph: KnowledgeGraph,
  options: CostOptions = {}
): Promise<CostAnalysis> {
  const hourlyRate = options.hourlyRate || DEFAULT_HOURLY_RATE
  const currency = options.currency || DEFAULT_CURRENCY

  const categories: DebtCategory[] = []
  const fileCosts: Map<string, CostlyFile> = new Map()

  // Gather all cost analyses
  const _complexityCost = await analyzeComplexityHotspots(
    rootDir,
    graph,
    hourlyRate,
    categories,
    fileCosts
  )

  const _cycleCost = await analyzeCircularDependencies(graph, hourlyRate, categories, fileCosts)

  await analyzeDeadCode(graph, hourlyRate, options, categories)

  // Build final results
  return buildFinalResults({
    totalDebt: categories.reduce((sum, cat) => sum + cat.cost, 0),
    categories,
    fileCosts,
    hourlyRate,
    currency,
  })
}

/**
 * Analyze complexity-based costs and accumulate in categories/fileCosts
 */
async function analyzeComplexityHotspots(
  rootDir: string,
  graph: KnowledgeGraph,
  hourlyRate: number,
  categories: DebtCategory[],
  fileCosts: Map<string, CostlyFile>
): Promise<number> {
  let hotspots: HotspotsResult | null = null
  try {
    hotspots = await analyzeHotspots(rootDir, graph, {})
  } catch {
    // Hotspots analysis not available
  }

  let complexityCost = 0
  if (hotspots && hotspots.hotspots.length > 0) {
    for (const spot of hotspots.hotspots) {
      const cost = calculateComplexityCost(spot.rawComplexity, spot.churnRate, hourlyRate)
      complexityCost += cost

      const existing = fileCosts.get(spot.file) || {
        file: spot.file,
        totalCost: 0,
        breakdown: { complexity: 0, deadCode: 0, cycles: 0 },
        priority: spot.priority as 'critical' | 'high' | 'medium' | 'low',
        estimatedFixTime: Math.ceil(spot.hotspotScore / 10),
      }
      existing.breakdown.complexity = (existing.breakdown.complexity || 0) + cost
      existing.totalCost += cost
      fileCosts.set(spot.file, existing)
    }

    categories.push({
      name: 'Complex files',
      cost: complexityCost,
      hours: Math.round(complexityCost / hourlyRate),
      fileCount: hotspots.hotspots.length,
      description: 'a year, for the most changed complex files',
    })
  }

  return complexityCost
}

/**
 * Analyze circular dependency costs and accumulate in categories/fileCosts
 */
async function analyzeCircularDependencies(
  graph: KnowledgeGraph,
  hourlyRate: number,
  categories: DebtCategory[],
  fileCosts: Map<string, CostlyFile>
): Promise<number> {
  let cycles: CyclesResult | null = null
  try {
    cycles = detectCycles(graph)
  } catch {
    // Cycles analysis not available
  }

  let cycleCost = 0
  if (cycles && cycles.cycles.length > 0) {
    for (const cycle of cycles.cycles) {
      const cost = calculateCycleCost(cycle.length, hourlyRate)
      cycleCost += cost

      for (const file of cycle.files) {
        const existing = fileCosts.get(file) || {
          file,
          totalCost: 0,
          breakdown: { complexity: 0, deadCode: 0, cycles: 0 },
          priority: cycle.severity as 'critical' | 'high' | 'medium' | 'low',
          estimatedFixTime: 4,
        }
        existing.breakdown.cycles = (existing.breakdown.cycles || 0) + cost / cycle.length
        existing.totalCost += cost / cycle.length
        fileCosts.set(file, existing)
      }
    }

    categories.push({
      name: 'Import cycles',
      cost: cycleCost,
      hours: Math.round(cycleCost / hourlyRate),
      fileCount: cycles.affectedFiles,
      description: 'once, to untangle import cycles',
    })
  }

  return cycleCost
}

/**
 * Analyze dead code costs and add to categories
 */
async function analyzeDeadCode(
  graph: KnowledgeGraph,
  hourlyRate: number,
  options: CostOptions,
  categories: DebtCategory[]
): Promise<void> {
  if (options.includeDeadCode === false) return

  const unused = findDeadCode(graph, { limit: 1 }).totalCount
  const deadCodeCostValue = Math.round(((unused * MINUTES_PER_UNUSED_EXPORT) / 60) * hourlyRate)

  if (deadCodeCostValue > 0) {
    categories.push({
      name: 'Unused exports',
      cost: deadCodeCostValue,
      hours: Math.round(deadCodeCostValue / hourlyRate),
      fileCount: unused,
      description: 'a year, for exports nothing imports',
    })
  }
}

/**
 * Build final cost analysis results from accumulated data
 */
function buildFinalResults(data: {
  totalDebt: number
  categories: DebtCategory[]
  fileCosts: Map<string, CostlyFile>
  hourlyRate: number
  currency: string
}): CostAnalysis {
  const topFiles = Array.from(data.fileCosts.values())
    .sort((a, b) => b.totalCost - a.totalCost)
    .slice(0, 10)

  const quickWins: QuickWin[] = Array.from(data.fileCosts.values())
    .filter((f) => f.estimatedFixTime <= 8 && f.totalCost > 500)
    .map((f) => ({
      file: f.file,
      cost: f.totalCost,
      fixTime: f.estimatedFixTime,
      roi: Math.round(f.totalCost / f.estimatedFixTime),
      recommendation: getRecommendation(f),
    }))
    .sort((a, b) => b.roi - a.roi)
    .slice(0, 5)

  return {
    totalDebt: data.totalDebt,
    categories: data.categories,
    topFiles,
    quickWins,
    hourlyRate: data.hourlyRate,
    currency: data.currency,
    analysisDate: new Date().toISOString().split('T')[0] ?? '',
  }
}

/**
 * Get recommendation for a costly file
 */
function getRecommendation(file: CostlyFile): string {
  if (file.breakdown.deadCode && file.breakdown.deadCode > file.totalCost * 0.5) {
    return 'Remove unused exports'
  }
  if (file.breakdown.complexity && file.breakdown.complexity > file.totalCost * 0.5) {
    return 'Extract complex logic into smaller functions'
  }
  if (file.breakdown.cycles && file.breakdown.cycles > file.totalCost * 0.5) {
    return 'Break circular dependency'
  }
  return 'Review and refactor'
}

/**
 * Format currency value
 */
function formatCurrency(value: number, currency: string): string {
  const symbols: Record<string, string> = {
    USD: '$',
    EUR: '\u20AC',
    GBP: '\u00A3',
    JPY: '\u00A5',
  }
  const symbol = symbols[currency] || '$'
  return `${symbol}${value.toLocaleString()}`
}

/**
 * Format cost analysis as a plain-text report
 */
export function formatCost(analysis: CostAnalysis): string {
  const money = (value: number) => formatCurrency(Math.round(value), analysis.currency)
  const lines: string[] = [
    'Tech debt cost (rough estimate)',
    '',
    `About ${money(analysis.totalDebt)} at ${money(analysis.hourlyRate)} an hour.`,
    '',
  ]

  for (const cat of [...analysis.categories].sort((a, b) => b.cost - a.cost)) {
    lines.push(`  ${cat.name.padEnd(24)}${money(cat.cost).padStart(10)}  ${cat.description}`)
  }
  if (analysis.categories.length > 0) lines.push('')

  if (analysis.topFiles.length > 0) {
    lines.push('Most expensive files')
    for (const file of analysis.topFiles.slice(0, 5)) {
      lines.push(`  ${money(file.totalCost).padStart(10)}  ${file.file}`)
    }
    lines.push('')
  }

  if (analysis.quickWins.length > 0) {
    lines.push('Start here')
    for (const win of analysis.quickWins) {
      lines.push(`  ${win.file}: ${win.recommendation}`)
    }
    lines.push('')
  }

  lines.push('How this is calculated')
  lines.push(
    `  Complex files: ${MINUTES_PER_COMPLEXITY_POINT} extra minute per complexity point, each time the file changes, for a year.`
  )
  lines.push(`  Unused exports: ${MINUTES_PER_UNUSED_EXPORT} minutes each per year.`)
  lines.push('  Import cycles: 4 to 40 hours each, once, by length.')
  lines.push('  These rates are assumptions, not measurements. Set your hourly rate with --rate.')

  return lines.join('\n')
}
