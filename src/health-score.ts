/**
 * The one health score.
 *
 * Every command, the dashboard, the MCP server and stored snapshots use this, so
 * the same scan always gives the same number.
 */

import { generateComplexityReport } from './analyzers/complexity.js'
import type { KnowledgeGraph } from './graph/types.js'

/** 100 minus five points per point of average function complexity, clamped to 0-100. */
export function healthScoreFromComplexity(averageComplexity: number): number {
  return Math.max(0, Math.min(100, Math.round(100 - averageComplexity * 5)))
}

/** Health of a scanned codebase, from the average complexity of its functions. */
export function codebaseHealthScore(graph: KnowledgeGraph): number {
  return healthScoreFromComplexity(generateComplexityReport(graph).averageComplexity)
}
