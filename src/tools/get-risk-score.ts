/**
 * Get Risk Score Tool
 *
 * MCP tool for analyzing commit/PR risk.
 */

import { z } from 'zod'
import type { KnowledgeGraph } from '../graph/types.js'
import { calculateRiskScore } from '../risk/scorer.js'
import type { RiskScore } from '../risk/types.js'

export const schema = {
  staged: z.boolean().optional().describe('Analyze staged changes (default: true)'),
  branch: z.string().optional().describe('Compare against this branch (e.g., "main")'),
  commit: z.string().optional().describe('Analyze a specific commit hash'),
}

export type Input = z.infer<z.ZodObject<typeof schema>>

export interface GetRiskScoreResult {
  risk: RiskScore
  summary: string
}

export async function execute(graph: KnowledgeGraph, input: Input): Promise<GetRiskScoreResult> {
  const risk = await calculateRiskScore(graph.metadata.rootDir, graph, {
    staged: input.staged !== false,
    branch: input.branch,
    commit: input.commit,
  })

  // Format detailed summary
  const lines: string[] = []

  lines.push(`## Risk Analysis: ${risk.level.toUpperCase()} (${risk.overall}/100)`)
  lines.push('')
  lines.push(risk.summary)
  lines.push('')

  // Factor breakdown
  lines.push('### Risk Factors')
  lines.push('')
  lines.push('| Factor | Score | Details |')
  lines.push('|--------|-------|---------|')

  for (const [, factor] of Object.entries(risk.factors)) {
    lines.push(`| ${factor.name} | ${factor.score}/100 | ${factor.details} |`)
  }

  lines.push('')

  // Detailed items for high-risk factors
  const highRiskFactors = Object.values(risk.factors).filter(
    (f) => f.score >= 50 && f.items && f.items.length > 0
  )

  if (highRiskFactors.length > 0) {
    lines.push('### Details')
    lines.push('')

    for (const factor of highRiskFactors) {
      lines.push(`**${factor.name}:**`)
      for (const item of factor.items || []) {
        lines.push(`- ${item}`)
      }
      lines.push('')
    }
  }

  // Recommendations
  if (risk.recommendations.length > 0) {
    lines.push('### Recommendations')
    lines.push('')
    for (const rec of risk.recommendations) {
      lines.push(`- ${rec}`)
    }
  }

  return {
    risk,
    summary: lines.join('\n'),
  }
}
