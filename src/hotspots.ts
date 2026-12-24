/**
 * Hotspots - Complexity x Churn
 *
 * Identifies files that are BOTH complex AND frequently changed.
 * These are the highest priority for refactoring.
 * Inspired by CodeScene's hotspot analysis.
 */

import { simpleGit } from 'simple-git'
import { type MinedCommit, mineCommits } from './analyzers/git-history.js'
import type { KnowledgeGraph } from './graph/types.js'
import { logger } from './lib/logger.js'

export interface Hotspot {
  file: string
  rawComplexity: number // Highest function complexity in the file
  commits: number // Commits in the time range
  complexity: number // 0-100 normalized
  churn: number // Number of changes in time period
  churnRate: number // Changes per week
  hotspotScore: number // complexity x churn (normalized 0-100)
  priority: 'critical' | 'high' | 'medium' | 'low'
  lastModified: Date
  topContributors: string[]
}

export interface HotspotsResult {
  hotspots: Hotspot[]
  summary: {
    criticalCount: number
    highCount: number
  }
  quadrants: {
    // For visualization
    highComplexityHighChurn: Hotspot[] // DANGER ZONE
    highComplexityLowChurn: Hotspot[] // Legacy debt
    lowComplexityHighChurn: Hotspot[] // Active development
    lowComplexityLowChurn: Hotspot[] // Healthy
  }
  timeRange: {
    since: Date
    until: Date
    weeks: number
  }
}

interface FileChurnData {
  commitCount: number
  lastModified: Date
  contributors: string[]
}

/**
 * Get churn data from git history
 */
async function getChurnData(rootDir: string, since: string): Promise<Map<string, FileChurnData>> {
  const churnMap = new Map<string, FileChurnData>()

  let commits: MinedCommit[] = []
  try {
    commits = await mineCommits(simpleGit(rootDir), { maxCommits: 10_000, since })
  } catch (error) {
    logger.warn({ error }, 'Could not read git history for hotspots')
  }

  for (const commit of commits) {
    for (const file of commit.files) {
      const existing = churnMap.get(file)
      if (existing) {
        existing.commitCount++
        if (!existing.contributors.includes(commit.author)) {
          existing.contributors.push(commit.author)
        }
      } else {
        churnMap.set(file, {
          commitCount: 1,
          lastModified: new Date(commit.date),
          contributors: [commit.author],
        })
      }
    }
  }

  return churnMap
}

/**
 * Percentile rank among the non-zero values. Zero stays zero: a file nobody changed
 * must not rank above others because most files were not changed either.
 */
export function normalizeToPercentile(values: number[], value: number): number {
  if (value <= 0) return 0
  const nonZero = values.filter((v) => v > 0)
  const rank = nonZero.filter((v) => v <= value).length
  return Math.round((rank / Math.max(nonZero.length, 1)) * 100)
}

/**
 * Get complexity for a file from the graph
 */
function getFileComplexity(graph: KnowledgeGraph, filePath: string): number {
  // Find the file node and get its complexity
  const fileNode = Object.values(graph.nodes).find(
    (n) => n.type === 'file' && n.filePath === filePath
  )

  if (fileNode?.complexity !== undefined) {
    return fileNode.complexity
  }

  // Calculate aggregate complexity from functions in the file
  const functionNodes = Object.values(graph.nodes).filter(
    (n) => n.type === 'function' && n.filePath === filePath && n.complexity !== undefined
  )

  if (functionNodes.length === 0) return 0

  // Use max complexity as the file's complexity indicator
  return Math.max(...functionNodes.map((n) => n.complexity!))
}

/**
 * Determine priority based on hotspot score
 */
function getPriority(score: number): 'critical' | 'high' | 'medium' | 'low' {
  if (score >= 75) return 'critical'
  if (score >= 50) return 'high'
  if (score >= 25) return 'medium'
  return 'low'
}

/**
 * Analyze hotspots in the codebase
 */
export async function analyzeHotspots(
  rootDir: string,
  graph: KnowledgeGraph,
  options: { since?: string; top?: number } = {}
): Promise<HotspotsResult> {
  const since = options.since || '3 months ago'
  const top = options.top || 20

  // Calculate time range
  const sinceDate = new Date()
  const match = since.match(/(\d+)\s*(month|week|day|year)s?\s*ago/i)
  if (match) {
    const amountStr = match[1]
    const unitStr = match[2]
    if (!amountStr || !unitStr) {
      // Invalid match, use default sinceDate
    } else {
      const amount = parseInt(amountStr, 10)
      const unit = unitStr.toLowerCase()
      switch (unit) {
        case 'day':
          sinceDate.setDate(sinceDate.getDate() - amount)
          break
        case 'week':
          sinceDate.setDate(sinceDate.getDate() - amount * 7)
          break
        case 'month':
          sinceDate.setMonth(sinceDate.getMonth() - amount)
          break
        case 'year':
          sinceDate.setFullYear(sinceDate.getFullYear() - amount)
          break
      }
    }
  }

  const weeks = Math.ceil((Date.now() - sinceDate.getTime()) / (1000 * 60 * 60 * 24 * 7))

  // Get churn data from git
  const churnData = await getChurnData(rootDir, since)

  // Get all file paths from the graph
  const fileNodes = Object.values(graph.nodes).filter((n) => n.type === 'file')

  // Collect raw values for normalization
  const allComplexities: number[] = []
  const allChurns: number[] = []

  for (const node of fileNodes) {
    const complexity = getFileComplexity(graph, node.filePath)
    const churn = churnData.get(node.filePath)?.commitCount || 0
    allComplexities.push(complexity)
    allChurns.push(churn)
  }

  // Build hotspot data
  const hotspots: Hotspot[] = []

  for (const node of fileNodes) {
    const rawComplexity = getFileComplexity(graph, node.filePath)
    const churnInfo = churnData.get(node.filePath)
    const rawChurn = churnInfo?.commitCount || 0

    // Skip files with no churn or no complexity
    if (rawChurn === 0 && rawComplexity === 0) continue

    // Normalize to 0-100
    const complexity = normalizeToPercentile(allComplexities, rawComplexity)
    const churn = normalizeToPercentile(allChurns, rawChurn)

    // Calculate hotspot score (geometric mean gives balanced weighting)
    const hotspotScore = Math.round(Math.sqrt(complexity * churn))

    const churnRate = rawChurn / Math.max(weeks, 1)

    hotspots.push({
      file: node.filePath,
      complexity,
      rawComplexity,
      churn,
      commits: rawChurn,
      churnRate: Math.round(churnRate * 10) / 10,
      hotspotScore,
      priority: getPriority(hotspotScore),
      lastModified: churnInfo?.lastModified || new Date(0),
      topContributors: churnInfo?.contributors.slice(0, 3) || [],
    })
  }

  // Sort by hotspot score
  hotspots.sort((a, b) => b.hotspotScore - a.hotspotScore)

  // Categorize into quadrants (using 50 as midpoint)
  const highComplexityHighChurn = hotspots.filter((h) => h.complexity >= 50 && h.churn >= 50)
  const highComplexityLowChurn = hotspots.filter((h) => h.complexity >= 50 && h.churn < 50)
  const lowComplexityHighChurn = hotspots.filter((h) => h.complexity < 50 && h.churn >= 50)
  const lowComplexityLowChurn = hotspots.filter((h) => h.complexity < 50 && h.churn < 50)

  // Calculate summary
  const topHotspots = hotspots.slice(0, top)
  const criticalCount = topHotspots.filter((h) => h.priority === 'critical').length
  const highCount = topHotspots.filter((h) => h.priority === 'high').length

  return {
    hotspots: topHotspots,
    summary: {
      criticalCount,
      highCount,
    },
    quadrants: {
      highComplexityHighChurn,
      highComplexityLowChurn,
      lowComplexityHighChurn,
      lowComplexityLowChurn,
    },
    timeRange: {
      since: sinceDate,
      until: new Date(),
      weeks,
    },
  }
}

/**
 * Format hotspots for display
 */
export function formatHotspots(result: HotspotsResult): string {
  const { quadrants } = result
  const since = result.timeRange.since.toLocaleDateString()
  const lines = [
    'Hotspots',
    `Complex files that also change often, since ${since} (${result.timeRange.weeks} weeks)`,
    '',
  ]

  if (result.hotspots.length === 0) {
    lines.push('No complex file changed in this period.')
    return lines.join('\n')
  }

  for (const hotspot of result.hotspots) {
    lines.push(`${String(hotspot.hotspotScore).padStart(3)}/100  ${hotspot.file}`)
    lines.push(
      `         total complexity ${hotspot.rawComplexity}, ${hotspot.commits} commit${hotspot.commits === 1 ? '' : 's'}, by ${hotspot.topContributors.join(', ') || 'unknown'}`
    )
  }

  lines.push('')
  lines.push('ALL FILES')
  lines.push(
    `${String(quadrants.highComplexityHighChurn.length).padStart(5)}  complex and changing`
  )
  lines.push(
    `${String(quadrants.highComplexityLowChurn.length).padStart(5)}  complex, rarely changed`
  )
  lines.push(`${String(quadrants.lowComplexityHighChurn.length).padStart(5)}  simple and changing`)
  lines.push(
    `${String(quadrants.lowComplexityLowChurn.length).padStart(5)}  simple, rarely changed`
  )
  lines.push('')
  lines.push('Scores rank files within this repository. They do not compare across repositories.')

  return lines.join('\n')
}
