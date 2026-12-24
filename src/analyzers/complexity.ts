/**
 * Complexity Analyzer
 *
 * Provides utilities for calculating and analyzing code complexity
 * across the codebase.
 */

import type { ComplexityThresholds } from '../config/index.js'
import { DEFAULT_CONFIG } from '../config/index.js'
import type { ComplexityHotspot, GraphNode, KnowledgeGraph } from '../graph/types.js'

export interface ComplexityReport {
  averageComplexity: number
  maxComplexity: number
  totalComplexity: number
  hotspots: ComplexityHotspot[]
  distribution: {
    low: number // 1-5
    medium: number // 6-10
    high: number // 11-20
    veryHigh: number // 21+
  }
}

/**
 * Default complexity thresholds (for backwards compatibility)
 * @deprecated Use getConfig(rootDir).complexity instead
 */
export const COMPLEXITY_THRESHOLDS = DEFAULT_CONFIG.complexity

/**
 * Get complexity category
 */
export function getComplexityCategory(
  complexity: number,
  thresholds: ComplexityThresholds = COMPLEXITY_THRESHOLDS
): 'low' | 'medium' | 'high' | 'veryHigh' {
  if (complexity <= thresholds.low) return 'low'
  if (complexity <= thresholds.medium) return 'medium'
  if (complexity <= thresholds.high) return 'high'
  return 'veryHigh'
}

/**
 * Get complexity emoji indicator
 */
export function getComplexityEmoji(
  complexity: number,
  thresholds: ComplexityThresholds = COMPLEXITY_THRESHOLDS
): string {
  const category = getComplexityCategory(complexity, thresholds)
  switch (category) {
    case 'low':
      return '🟢'
    case 'medium':
      return '🟡'
    case 'high':
      return '🟠'
    case 'veryHigh':
      return '🔴'
  }
}

/**
 * Find complexity hotspots in the graph
 */
export function findComplexityHotspots(
  graph: KnowledgeGraph,
  options: {
    limit?: number
    threshold?: number
    includeFiles?: boolean
    thresholds?: ComplexityThresholds
  } = {}
): ComplexityHotspot[] {
  const thresholds = options.thresholds || COMPLEXITY_THRESHOLDS
  const { limit = 10, threshold = thresholds.medium, includeFiles = false } = options

  const hotspots: ComplexityHotspot[] = []

  for (const node of Object.values(graph.nodes)) {
    if (!node.complexity || node.complexity < threshold) continue

    // Skip file nodes unless explicitly included
    if (node.type === 'file' && !includeFiles) continue

    hotspots.push({
      filePath: node.filePath,
      name: node.name,
      type: node.type,
      complexity: node.complexity,
      lineStart: node.lineStart,
      lineEnd: node.lineEnd,
    })
  }

  return hotspots.sort((a, b) => b.complexity - a.complexity).slice(0, limit)
}

const worstFunctionsByGraph = new WeakMap<
  KnowledgeGraph,
  Map<string, { complexity: number; name: string }>
>()

/**
 * The most complex function in a file. A file node's own `complexity` is the sum of its
 * functions, so limits meant for one function must use this instead.
 */
export function worstFunction(
  graph: KnowledgeGraph,
  filePath: string
): { complexity: number; name: string } | undefined {
  let byFile = worstFunctionsByGraph.get(graph)
  if (!byFile) {
    byFile = new Map()
    for (const node of Object.values(graph.nodes)) {
      if (node.type === 'file' || node.complexity === undefined) continue
      const current = byFile.get(node.filePath)
      if (!current || node.complexity > current.complexity) {
        byFile.set(node.filePath, { complexity: node.complexity, name: node.name })
      }
    }
    worstFunctionsByGraph.set(graph, byFile)
  }
  return byFile.get(filePath)
}

/**
 * Generate complexity report for a codebase
 */
export function generateComplexityReport(
  graph: KnowledgeGraph,
  thresholds: ComplexityThresholds = COMPLEXITY_THRESHOLDS
): ComplexityReport {
  const nodesWithComplexity = Object.values(graph.nodes).filter(
    (n) => n.type !== 'file' && n.complexity !== undefined
  )

  if (nodesWithComplexity.length === 0) {
    return {
      averageComplexity: 0,
      maxComplexity: 0,
      totalComplexity: 0,
      hotspots: [],
      distribution: { low: 0, medium: 0, high: 0, veryHigh: 0 },
    }
  }

  const complexities = nodesWithComplexity.map((n) => n.complexity!)
  const totalComplexity = complexities.reduce((sum, c) => sum + c, 0)
  const averageComplexity = totalComplexity / complexities.length
  const maxComplexity = Math.max(...complexities)

  const distribution = {
    low: 0,
    medium: 0,
    high: 0,
    veryHigh: 0,
  }

  for (const complexity of complexities) {
    const category = getComplexityCategory(complexity, thresholds)
    distribution[category]++
  }

  const hotspots = findComplexityHotspots(graph, { limit: 20, thresholds })

  return {
    averageComplexity: Math.round(averageComplexity * 100) / 100,
    maxComplexity,
    totalComplexity,
    hotspots,
    distribution,
  }
}

/**
 * Compare complexity between two versions of a graph
 */
export function compareComplexity(
  before: KnowledgeGraph,
  after: KnowledgeGraph
): {
  improved: ComplexityHotspot[]
  worsened: ComplexityHotspot[]
  unchanged: number
} {
  const improved: ComplexityHotspot[] = []
  const worsened: ComplexityHotspot[] = []
  let unchanged = 0

  for (const nodeId of Object.keys(after.nodes)) {
    const beforeNode = before.nodes[nodeId]
    const afterNode = after.nodes[nodeId]

    if (!afterNode || !beforeNode || !afterNode.complexity || !beforeNode.complexity) continue

    const diff = afterNode.complexity - beforeNode.complexity

    if (diff > 0) {
      worsened.push({
        filePath: afterNode.filePath,
        name: afterNode.name,
        type: afterNode.type,
        complexity: afterNode.complexity,
        lineStart: afterNode.lineStart,
        lineEnd: afterNode.lineEnd,
      })
    } else if (diff < 0) {
      improved.push({
        filePath: afterNode.filePath,
        name: afterNode.name,
        type: afterNode.type,
        complexity: afterNode.complexity,
        lineStart: afterNode.lineStart,
        lineEnd: afterNode.lineEnd,
      })
    } else {
      unchanged++
    }
  }

  return { improved, worsened, unchanged }
}

/**
 * Get complexity by directory
 */
export function getComplexityByDirectory(
  graph: KnowledgeGraph
): Map<string, { totalComplexity: number; fileCount: number; avgComplexity: number }> {
  const dirStats = new Map<string, { totalComplexity: number; fileCount: number }>()

  for (const node of Object.values(graph.nodes)) {
    if (node.type !== 'file' || !node.complexity) continue

    const dir = node.filePath.split('/').slice(0, -1).join('/') || '.'

    const existing = dirStats.get(dir) || { totalComplexity: 0, fileCount: 0 }
    existing.totalComplexity += node.complexity
    existing.fileCount++
    dirStats.set(dir, existing)
  }

  const result = new Map<
    string,
    { totalComplexity: number; fileCount: number; avgComplexity: number }
  >()

  for (const [dir, stats] of dirStats) {
    result.set(dir, {
      ...stats,
      avgComplexity: Math.round((stats.totalComplexity / stats.fileCount) * 100) / 100,
    })
  }

  return result
}

/**
 * Suggest refactoring targets based on complexity
 */
export function suggestRefactoringTargets(
  graph: KnowledgeGraph,
  thresholds: ComplexityThresholds = COMPLEXITY_THRESHOLDS
): Array<{
  node: GraphNode
  reason: string
  priority: 'high' | 'medium' | 'low'
}> {
  const suggestions: Array<{
    node: GraphNode
    reason: string
    priority: 'high' | 'medium' | 'low'
  }> = []

  for (const node of Object.values(graph.nodes)) {
    if (node.type === 'file') continue
    if (!node.complexity) continue

    // Very high complexity
    if (node.complexity > thresholds.high) {
      suggestions.push({
        node,
        reason: `Cyclomatic complexity of ${node.complexity} is very high. Consider breaking into smaller functions.`,
        priority: 'high',
      })
    }
    // High complexity
    else if (node.complexity > thresholds.medium) {
      suggestions.push({
        node,
        reason: `Cyclomatic complexity of ${node.complexity} is above recommended threshold.`,
        priority: 'medium',
      })
    }

    // Long functions (rough heuristic: >50 lines with moderate complexity)
    const lineCount = node.lineEnd - node.lineStart
    if (lineCount > 50 && node.complexity > thresholds.low) {
      suggestions.push({
        node,
        reason: `Function spans ${lineCount} lines. Consider extracting helper functions.`,
        priority: 'medium',
      })
    }
  }

  return suggestions.sort((a, b) => {
    const priorityOrder = { high: 0, medium: 1, low: 2 }
    return priorityOrder[a.priority] - priorityOrder[b.priority]
  })
}
