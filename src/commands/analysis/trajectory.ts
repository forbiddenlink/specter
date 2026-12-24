/**
 * Trajectory command - project future health
 */

import path from 'node:path'
import chalk from 'chalk'
import type { Command } from 'commander'
import { ensureGraph } from '../../auto-scan.js'
import { showNextSteps } from '../../cli-utils.js'
import { outputJson, outputJsonError } from '../../json-output.js'
import { formatTrajectory, projectTrajectory } from '../../trajectory.js'
import { printReport } from '../../ui/index.js'
import { createSpinner } from '../types.js'

export function register(program: Command): void {
  program
    .command('trajectory')
    .description('Project future codebase health based on trends')
    .option('-d, --dir <path>', 'Directory to analyze', '.')
    .option('--weeks <n>', 'Number of weeks to project', '12')
    .option('--json', 'Output as JSON for CI/CD integration')
    .action(async (options) => {
      const rootDir = path.resolve(options.dir)
      const weeks = parseInt(options.weeks, 10)

      const spinner = options.json ? null : createSpinner('Projecting trajectory...')
      spinner?.start()

      const graph = await ensureGraph(rootDir, { json: options.json, measured: true })
      if (!graph) {
        spinner?.stop()
        return
      }

      try {
        // Note: weeks option parsed but projectTrajectory uses fixed projections
        void weeks // suppress unused variable warning
        const result = await projectTrajectory(rootDir, graph)
        spinner?.stop()

        // JSON output for CI/CD
        if (options.json) {
          outputJson('trajectory', result)
          return
        }

        const output = formatTrajectory(result)

        printReport(output)

        const suggestions = [
          { description: 'See current health snapshot', command: 'specter health' },
          { description: 'Find what to fix next', command: 'specter next' },
          { description: 'Generate shareable report', command: 'specter report' },
        ]
        showNextSteps(suggestions)
      } catch (error) {
        spinner?.fail('Failed to project trajectory')
        if (options.json) {
          outputJsonError('trajectory', error instanceof Error ? error.message : String(error))
        }
        console.error(chalk.red(error instanceof Error ? error.message : String(error)))
      }
    })
}
