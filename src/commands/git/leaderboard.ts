/**
 * Leaderboard command - Team gamification stats
 */

import path from 'node:path'
import chalk from 'chalk'
import type { Command } from 'commander'
import { exportToPng, getRepoUrl, isPngExportAvailable } from '../../export-png.js'
import { loadGraph } from '../../graph/persistence.js'
import { outputJson, outputJsonError } from '../../json-output.js'
import { formatLeaderboard, generateLeaderboard } from '../../leaderboard.js'
import { printReport } from '../../ui/index.js'
import { createSpinner, showShareLinks } from '../types.js'

export function register(program: Command): void {
  program
    .command('leaderboard')
    .description("Show team gamification stats - who's improving the codebase?")
    .option('-d, --dir <path>', 'Directory to analyze', '.')
    .option('--since <date>', 'Start date (e.g., "30 days ago", "2024-01-01")', '30 days ago')
    .option('--limit <n>', 'Number of contributors to show', '10')
    .option('--png <file>', 'Export as PNG image for sharing')
    .option('--qr', 'Add QR code linking to repo (with --png)')
    .option('--json', 'Output as JSON for CI/CD integration')
    .action(async (options) => {
      const rootDir = path.resolve(options.dir)

      const graph = await loadGraph(rootDir)

      if (!graph) {
        if (options.json) {
          outputJsonError('leaderboard', 'No graph found. Run `specter scan` first.')
        }
        console.log(chalk.yellow('No graph found. Run `specter scan` first.'))
        return
      }

      const spinner = options.json ? null : createSpinner('Analyzing contributor impact...')
      spinner?.start()

      try {
        const result = await generateLeaderboard(rootDir, graph, {
          since: options.since,
          limit: parseInt(options.limit, 10),
        })
        spinner?.stop()

        // JSON output for CI/CD
        if (options.json) {
          outputJson('leaderboard', {
            entries: result.entries,
            teamStats: result.teamStats,
            timeRange: result.timeRange,
          })
          return
        }

        const output = formatLeaderboard(result)

        // PNG export
        if (options.png) {
          const pngAvailable = await isPngExportAvailable()
          if (!pngAvailable) {
            console.log(
              chalk.red('PNG export requires the canvas package. Install with: npm install canvas')
            )
            return
          }

          const pngSpinner = createSpinner('Generating shareable image...')
          pngSpinner.start()

          const qrUrl = options.qr ? await getRepoUrl(rootDir) : undefined
          const outputPath = await exportToPng(output, options.png, { qrUrl: qrUrl || undefined })

          pngSpinner.succeed(`Image saved to ${outputPath}`)
          showShareLinks('leaderboard', qrUrl)
          return
        }

        // Console output with colors
        printReport(output)
      } catch (error) {
        if (options.json) {
          outputJsonError('leaderboard', error instanceof Error ? error.message : String(error))
        }
        spinner?.fail('Failed to generate leaderboard')
        console.error(chalk.red(error instanceof Error ? error.message : String(error)))
      }
    })
}
