/**
 * Vitals command - real-time vital signs dashboard
 */

import path from 'node:path'
import chalk from 'chalk'
import type { Command } from 'commander'
import { generateComplexityReport } from '../../analyzers/complexity.js'
import { ensureGraph } from '../../auto-scan.js'
import { showNextSteps } from '../../cli-utils.js'
import { getGraphStats } from '../../graph/builder.js'
import { healthScoreFromComplexity } from '../../health-score.js'
import { loadSnapshots } from '../../history/storage.js'
import { outputJson } from '../../json-output.js'
import { execute as findDeadCode } from '../../tools/get-dead-code.js'
import { coloredSparkline } from '../../ui/index.js'
import {
  formatHealthIndicator,
  getBusFactorStatus,
  getComplexityStatus,
  getDeadExportsStatus,
  getHealthStatus,
  type VitalsMetrics,
} from './vitals-helpers.js'

export function register(program: Command): void {
  program
    .command('vitals')
    .alias('vit')
    .description('Show codebase vital signs')
    .option('-d, --dir <path>', 'Directory to analyze', '.')
    .option('--live', 'Live updating mode')
    .option('--json', 'Output as JSON for CI/CD integration')
    .action(async (options) => {
      const rootDir = path.resolve(options.dir)

      const graph = await ensureGraph(rootDir, { json: options.json, measured: true })
      if (!graph) return

      const report = generateComplexityReport(graph)
      const stats = getGraphStats(graph)

      // Get file paths for bus factor analysis
      const filePaths = Object.values(graph.nodes)
        .filter((n) => n.type === 'file')
        .map((n) => n.filePath)

      // Analyze bus factor
      const { analyzeKnowledgeDistribution } = await import('../../analyzers/knowledge.js')
      const busFactor = await analyzeKnowledgeDistribution(rootDir, filePaths, {
        maxCommits: 200,
      })

      // Calculate health score
      const healthScore = healthScoreFromComplexity(report.averageComplexity)

      // Count dead/unused exports
      const deadExports = findDeadCode(graph, { limit: 1 }).totalCount

      // Load snapshots for heartbeat sparkline
      const snapshots = await loadSnapshots(rootDir)

      // Get node health, bus factor, and compute metrics
      const metrics: VitalsMetrics = {
        healthScore,
        avgComplexity: report.averageComplexity,
        busFactorValue: busFactor.overallBusFactor,
        deadExports,
        healthTrend:
          snapshots.length >= 2 && snapshots[0] && snapshots[1]
            ? snapshots[0].metrics.healthScore - snapshots[1].metrics.healthScore
            : undefined,
        fileCount: stats.fileCount,
      }

      // JSON output for CI/CD
      if (options.json) {
        outputJson('vitals', {
          healthScore: Math.round(metrics.healthScore),
          pulseStatus: getHealthStatus(metrics.healthScore).status,
          avgComplexity: metrics.avgComplexity,
          busFactor: metrics.busFactorValue,
          deadExports: metrics.deadExports,
          stats: {
            fileCount: stats.fileCount,
            totalLines: stats.totalLines,
            nodeCount: stats.nodeCount,
            edgeCount: stats.edgeCount,
          },
          recentSnapshots: snapshots.slice(0, 5).map((s) => ({
            timestamp: s.timestamp,
            healthScore: s.metrics.healthScore,
          })),
        })
        return
      }

      const heartbeatData = snapshots
        .slice(0, 30)
        .reverse()
        .map((s) => s.metrics.healthScore)

      // Get all status information
      const healthStatus = getHealthStatus(metrics.healthScore)
      const complexityStatus = getComplexityStatus(metrics.avgComplexity)
      const busFactorStatus = getBusFactorStatus(metrics.busFactorValue, busFactor.contributorCount)
      const deadExportsStatus = getDeadExportsStatus(metrics.deadExports)
      const healthIndicator = formatHealthIndicator(metrics.healthTrend)

      const row = (label: string, value: string, status: string) =>
        console.log(`  ${label.padEnd(16)}${value.padEnd(10)}${status}`)

      console.log()
      console.log(`  ${chalk.bold('Vital signs')}`)
      console.log()
      row(
        'Health',
        `${Math.round(metrics.healthScore)}/100`,
        `${healthStatus.color(healthStatus.status.toLowerCase())}  ${healthIndicator}`
      )
      row(
        'Complexity',
        `${metrics.avgComplexity.toFixed(1)} avg`,
        complexityStatus.color(complexityStatus.statusText)
      )
      row('Bus factor', busFactorStatus.status, busFactorStatus.color(busFactorStatus.statusText))
      row(
        'Unused exports',
        String(metrics.deadExports),
        deadExportsStatus.color(deadExportsStatus.statusText)
      )
      console.log()
      if (heartbeatData.length >= 2) {
        console.log(
          `  Health over the last ${heartbeatData.length} scans  ${coloredSparkline(heartbeatData, true)}`
        )
      } else {
        console.log('  Scan again later to see how health changes.')
      }
      console.log()

      // Show next steps suggestions
      if (!options.json) {
        const suggestions = [
          {
            description: 'Get detailed health metrics',
            command: 'specter health',
          },
          {
            description: 'Track trends over time',
            command: 'specter trajectory',
          },
          {
            description: "See yesterday's summary",
            command: 'specter morning',
          },
        ]

        // Add context-specific suggestion based on health
        if (metrics.healthScore < 60) {
          suggestions.unshift({
            description: 'Find critical hotspots to refactor',
            command: 'specter hotspots',
          })
        }

        showNextSteps(suggestions)
      }
    })
}
