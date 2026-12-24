/**
 * Trends command - show health trends over time
 */

import path from 'node:path'
import chalk from 'chalk'
import type { Command } from 'commander'
import { ensureGraph } from '../../auto-scan.js'
import { showNextSteps } from '../../cli-utils.js'
import { loadSnapshots } from '../../history/storage.js'
import { analyzeTrends, getTimeSpan } from '../../history/trends.js'
import { outputJson } from '../../json-output.js'
import { formatTrendComment } from '../../personality/formatter.js'
import type { PersonalityMode } from '../../personality/types.js'
import { getGrade } from '../../ui/colors.js'
import { coloredSparkline, healthBar } from '../../ui/index.js'

export function register(program: Command): void {
  program
    .command('trends')
    .description('Show health trends over time')
    .option('-d, --dir <path>', 'Directory to analyze', '.')
    .option('--period <period>', 'Time period: day, week, month, all', 'week')
    .option(
      '-p, --personality <mode>',
      'Output personality: default, mentor, critic, historian, cheerleader, minimalist, noir, therapist, roast, dramatic, ghost, executive, zen, pirate, motivational, sage, hacker, poet, valley',
      'default'
    )
    .option('--json', 'Output as JSON for CI/CD integration')
    .action(async (options) => {
      const rootDir = path.resolve(options.dir)
      const period = options.period as 'day' | 'week' | 'month' | 'all'
      const personality = options.personality as PersonalityMode

      const graph = await ensureGraph(rootDir, { json: options.json, measured: true })
      if (!graph) return

      const snapshots = await loadSnapshots(rootDir)
      const snapshotCount = snapshots.length

      if (snapshotCount === 0) {
        if (options.json) {
          outputJson('trends', { snapshots: [], analysis: null }, { period })
          return
        }
        console.log(
          chalk.yellow(
            'No health history yet. Run `specter scan` a few times to build up trend data.'
          )
        )
        return
      }

      const analysis = analyzeTrends(snapshots)
      const timeSpan = getTimeSpan(snapshots)

      // JSON output for CI/CD
      if (options.json) {
        const selectedTrend = analysis.trends[period]
        outputJson(
          'trends',
          {
            current: analysis.current?.metrics || null,
            snapshotCount,
            timeSpan,
            period,
            trend: selectedTrend
              ? {
                  direction: selectedTrend.direction,
                  changePercent: selectedTrend.changePercent,
                  insights: selectedTrend.insights,
                }
              : null,
            snapshots: snapshots.map((s) => ({
              timestamp: s.timestamp,
              commitHash: s.commitHash,
              metrics: s.metrics,
            })),
          },
          { personality, period }
        )
        return
      }

      console.log()
      console.log(`  ${chalk.bold('Health trends')}`)
      console.log()

      if (analysis.current) {
        const { healthScore, hotspotCount, fileCount, totalLines } = analysis.current.metrics
        console.log(`  Health now  ${healthScore}/100 (grade ${getGrade(healthScore)})`)
        console.log(`  ${healthBar(healthScore, 40)}`)
        console.log(
          `  ${fileCount} files, ${totalLines.toLocaleString()} lines, ${hotspotCount} hotspots`
        )
        if (analysis.current.commitHash) {
          console.log(chalk.dim(`  Commit ${analysis.current.commitHash}`))
        }
        console.log()
      }

      if (snapshots.length >= 2) {
        const scores = [...snapshots].reverse().map((s) => s.metrics.healthScore)
        console.log(`  Health over ${timeSpan} (${snapshotCount} snapshots)`)
        console.log(`  ${coloredSparkline(scores, true)}`)
        console.log()
      }

      const selectedTrend = analysis.trends[period]
      if (selectedTrend && selectedTrend.snapshots.length >= 1) {
        const periodLabel = {
          day: 'Today',
          week: 'This week',
          month: 'This month',
          all: 'All time',
        }[period]
        const { changePercent, direction } = selectedTrend
        const change =
          changePercent === 0 ? '' : ` (${changePercent > 0 ? '+' : ''}${changePercent}%)`
        console.log(`  ${chalk.bold(periodLabel)}: ${direction}${change}`)
        for (const insight of selectedTrend.insights.slice(0, 5)) {
          console.log(`  - ${insight}`)
        }
      } else {
        console.log(`  Not enough scans yet for a ${period} trend.`)
      }

      if (selectedTrend && personality !== 'default') {
        const personalitySummary = formatTrendComment(
          selectedTrend.direction,
          selectedTrend.changePercent,
          personality
        )
        console.log()
        console.log(`  ${personalitySummary}`)
      }

      if (!options.json) {
        const suggestions = [
          { description: 'See current health score', command: 'specter health' },
          { description: 'Track project trajectory', command: 'specter trajectory' },
          { description: 'Find what changed', command: 'specter changelog' },
        ]
        console.log()
        showNextSteps(suggestions)
      }
    })
}
