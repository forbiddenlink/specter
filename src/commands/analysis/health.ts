/**
 * Health command - show codebase health report
 */

import path from 'node:path'
import chalk from 'chalk'
import type { Command } from 'commander'
import { generateComplexityReport } from '../../analyzers/complexity.js'
import { ensureGraph } from '../../auto-scan.js'
import { showNextSteps } from '../../cli-utils.js'
import { exportToPng, getRepoUrl, isPngExportAvailable } from '../../export-png.js'
import { healthScoreFromComplexity } from '../../health-score.js'
import { outputJson } from '../../json-output.js'
import { formatHealthComment } from '../../personality/formatter.js'
import type { PersonalityMode } from '../../personality/types.js'
import { animateScore, timingBadge } from '../../ui/progress.js'
import { createSpinner, showShareLinks } from '../types.js'

export function register(program: Command): void {
  program
    .command('health')
    .alias('h')
    .description('Generate a codebase health report')
    .option('-d, --dir <path>', 'Directory to analyze', '.')
    .option('-l, --limit <n>', 'Number of hotspots to show', '10')
    .option(
      '-p, --personality <mode>',
      'Output personality: default, mentor, critic, historian, cheerleader, minimalist, noir, therapist, roast, dramatic, ghost, executive, zen, pirate, motivational, sage, hacker, poet, valley',
      'default'
    )
    .option('--exit-code', 'Exit with code 1 if health score is below threshold')
    .option('--threshold <n>', 'Health score threshold for --exit-code (default: 50)', '50')
    .option('--png <file>', 'Export as PNG image for sharing')
    .option('--social', 'Optimize PNG for Twitter/LinkedIn (1200x630)')
    .option('--qr', 'Add QR code linking to repo (with --png)')
    .option('--share [file]', 'Generate shareable social media card (PNG)')
    .option('--json', 'Output as JSON for CI/CD integration')
    .addHelpText(
      'after',
      `
Examples:
  $ specter health
  $ specter h --personality critic
  $ specter health --exit-code --threshold 70
  $ specter h --png health.png --social
  $ specter h --share`
    )
    .action(async (options) => {
      const rootDir = path.resolve(options.dir)
      const limit = parseInt(options.limit, 10)
      const personality = options.personality as PersonalityMode
      const exitCode = options.exitCode
      const threshold = parseInt(options.threshold, 10)

      // --share is a convenience alias for --png + --social
      if (options.share) {
        const shareFile = typeof options.share === 'string' ? options.share : 'specter-health.png'
        options.png = shareFile
        options.social = true
      }

      const graph = await ensureGraph(rootDir, { json: options.json, measured: true })
      if (!graph) return

      const startTime = Date.now()
      const report = generateComplexityReport(graph)
      const healthScore = healthScoreFromComplexity(report.averageComplexity)

      // JSON output for CI/CD
      if (options.json) {
        outputJson(
          'health',
          {
            healthScore: Math.round(healthScore),
            averageComplexity: report.averageComplexity,
            maxComplexity: report.maxComplexity,
            distribution: report.distribution,
            hotspots: report.hotspots.slice(0, limit).map((h) => ({
              filePath: h.filePath,
              name: h.name,
              type: h.type,
              complexity: h.complexity,
              lineStart: h.lineStart,
              lineEnd: h.lineEnd,
            })),
            totalHotspots: report.hotspots.length,
          },
          { personality, threshold }
        )
        if (exitCode && healthScore < threshold) {
          process.exit(1)
        }
        return
      }

      // Helper for progress bars
      const progressBar = (
        value: number,
        max: number,
        width: number,
        color: (s: string) => string
      ): string => {
        const filled = Math.round((value / max) * width)
        const empty = width - filled
        return color('█'.repeat(filled)) + chalk.dim('░'.repeat(empty))
      }

      // Calculate totals for progress bars
      const totalFunctions =
        report.distribution.low +
        report.distribution.medium +
        report.distribution.high +
        report.distribution.veryHigh
      const barWidth = 20

      // Overall score
      const scoreColor =
        healthScore >= 80 ? chalk.green : healthScore >= 60 ? chalk.yellow : chalk.red

      // Build output as array of lines
      const lines: string[] = []
      lines.push('')
      lines.push(`  ${chalk.bold('Health report')}`)
      lines.push('')
      lines.push(`  Health score  ${Math.round(healthScore)}/100`)
      lines.push(`  ${progressBar(healthScore, 100, 40, scoreColor)}`)
      lines.push('')

      const formatRow = (label: string, count: number, color: (s: string) => string) =>
        `  ${label.padEnd(16)}${progressBar(count, totalFunctions || 1, barWidth, color)} ${String(count).padStart(5)}`

      lines.push(`  ${chalk.bold('Complexity')}`)
      lines.push(formatRow('Low (1-5)', report.distribution.low, chalk.green))
      lines.push(formatRow('Medium (6-10)', report.distribution.medium, chalk.yellow))
      lines.push(formatRow('High (11-20)', report.distribution.high, chalk.hex('#FFA500')))
      lines.push(formatRow('Critical (21+)', report.distribution.veryHigh, chalk.red))
      lines.push('')

      if (report.hotspots.length > 0) {
        lines.push(`  ${chalk.bold('Most complex')}`)
        for (const hotspot of report.hotspots.slice(0, limit)) {
          lines.push(
            `  ${String(hotspot.complexity).padStart(3)}  ${hotspot.name}  ${chalk.dim(`${hotspot.filePath}:${hotspot.lineStart}`)}`
          )
        }
      } else {
        lines.push('  No complex functions found.')
      }

      if (personality !== 'default') {
        lines.push('')
        lines.push(`  ${formatHealthComment(healthScore, personality)}`)
      }

      const duration = Date.now() - startTime
      lines.push('')
      lines.push(chalk.dim(`  Analyzed in ${timingBadge(duration)}`))

      const output = lines.join('\n')

      // PNG export
      if (options.png) {
        const pngAvailable = await isPngExportAvailable()
        if (!pngAvailable) {
          console.log(
            chalk.red('PNG export requires the canvas package. Install with: npm install canvas')
          )
          return
        }

        const spinner = createSpinner('Generating shareable health report image...')
        spinner.start()

        const qrUrl = options.qr ? await getRepoUrl(rootDir) : undefined
        const outputPath = await exportToPng(output, options.png, {
          qrUrl: qrUrl || undefined,
          socialFormat: options.social,
        })

        spinner.succeed(`Image saved to ${outputPath}`)
        if (options.share) {
          console.log(
            chalk.dim('  Share your codebase health on Twitter, LinkedIn, or your team chat!')
          )
        }
        showShareLinks('health', qrUrl)
        return
      }

      // Animate score reveal if in TTY, then show full report
      if (process.stdout.isTTY && !options.png) {
        await animateScore('Health Score', Math.round(healthScore))
        console.log()
      }

      console.log(output)

      // Show next steps suggestions
      if (!options.json) {
        const suggestions = [
          {
            description: 'Find the most problematic files',
            command: 'specter hotspots',
          },
          {
            description: 'Get AI suggestions for improvements',
            command: 'specter ask "How can I improve code quality?"',
          },
          {
            description: 'Track health over time',
            command: 'specter trajectory',
          },
        ]

        // Adjust suggestions based on health score
        if (healthScore < 60) {
          suggestions.unshift({
            description: 'Get immediate refactoring suggestions',
            command: 'specter fix',
          })
        }

        console.log()
        showNextSteps(suggestions)
      }

      // Exit with error code if health is below threshold
      if (exitCode && healthScore < threshold) {
        console.log()
        console.log(
          chalk.red(`  Health score ${Math.round(healthScore)} is below threshold ${threshold}`)
        )
        process.exit(1)
      }
    })
}
