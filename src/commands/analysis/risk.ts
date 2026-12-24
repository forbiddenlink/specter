/**
 * Risk command - analyze commit/PR risk
 */

import path from 'node:path'
import chalk from 'chalk'
import type { Command } from 'commander'
import { ensureGraph } from '../../auto-scan.js'
import { outputJson, outputJsonError } from '../../json-output.js'
import { formatRiskComment } from '../../personality/formatter.js'
import type { PersonalityMode } from '../../personality/types.js'
import { stripEmoji } from '../../ui/index.js'
import { createSpinner } from '../types.js'

export function register(program: Command): void {
  program
    .command('risk')
    .description('Analyze risk of staged changes or commits')
    .option('-d, --dir <path>', 'Directory to analyze', '.')
    .option('--staged', 'Analyze staged changes (default)', true)
    .option('-b, --branch <branch>', 'Compare against branch')
    .option('-c, --commit <hash>', 'Analyze specific commit')
    .option(
      '-p, --personality <mode>',
      'Output personality: default, mentor, critic, historian, cheerleader, minimalist, noir, therapist, roast, dramatic, ghost, executive, zen, pirate, motivational, sage, hacker, poet, valley',
      'default'
    )
    .option('--json', 'Output as JSON for CI/CD integration')
    .action(async (options) => {
      const rootDir = path.resolve(options.dir)
      const personality = options.personality as PersonalityMode

      const graph = await ensureGraph(rootDir, { json: options.json })
      if (!graph) return

      const spinner = options.json ? null : createSpinner('Analyzing risk...')
      spinner?.start()

      try {
        // Dynamic import to avoid loading risk code unless needed
        const { calculateRiskScore } = await import('../../risk/scorer.js')

        const risk = await calculateRiskScore(rootDir, graph, {
          staged: options.staged,
          branch: options.branch,
          commit: options.commit,
        })

        spinner?.stop()

        // JSON output for CI/CD
        if (options.json) {
          outputJson(
            'risk',
            {
              overall: risk.overall,
              level: risk.level,
              factors: risk.factors,
              recommendations: risk.recommendations,
              summary: risk.summary,
            },
            { personality }
          )
          return
        }

        // Display risk score with visual
        const levelColor =
          risk.level === 'low'
            ? chalk.green
            : risk.level === 'medium'
              ? chalk.yellow
              : risk.level === 'high'
                ? chalk.hex('#FFA500')
                : chalk.red

        const bar = (score: number, width: number, color: (text: string) => string) => {
          const filled = Math.round((score / 100) * width)
          return color('█'.repeat(filled)) + chalk.dim('░'.repeat(width - filled))
        }

        console.log()
        console.log(`  ${chalk.bold('Change risk')}`)
        console.log()
        console.log(`  ${levelColor(risk.level)}, ${risk.overall}/100`)
        console.log(`  ${bar(risk.overall, 40, levelColor)}`)
        console.log()

        console.log(`  ${chalk.bold('What drives it')}`)
        for (const factor of Object.values(risk.factors)) {
          if (factor.measured === false) {
            console.log(`  ${factor.name.padEnd(18)} ${chalk.dim('not measured in this language')}`)
            continue
          }
          const color =
            factor.score <= 25
              ? chalk.green
              : factor.score <= 50
                ? chalk.yellow
                : factor.score <= 75
                  ? chalk.hex('#FFA500')
                  : chalk.red
          console.log(
            `  ${factor.name.padEnd(18)} ${bar(factor.score, 12, color)} ${String(factor.score).padStart(3)}`
          )
        }

        if (risk.recommendations.length > 0) {
          console.log()
          console.log(`  ${chalk.bold('Before you commit')}`)
          for (const rec of risk.recommendations) {
            console.log(`  - ${stripEmoji(rec)}`)
          }
        }

        // Summary with personality
        console.log()
        if (personality !== 'default') {
          const personalitySummary = formatRiskComment(risk.level, risk.overall, personality)
          console.log(`  ${personalitySummary}`)
        } else {
          console.log(`  ${stripEmoji(risk.summary)}`)
        }
        console.log()
      } catch (error) {
        spinner?.fail('Risk analysis failed')
        if (options.json) {
          outputJsonError('risk', error instanceof Error ? error.message : String(error))
        }
        console.error(chalk.red(error instanceof Error ? error.message : String(error)))
      }
    })
}
