/**
 * Breaking Changes command - detect breaking changes
 */

import path from 'node:path'
import chalk from 'chalk'
import type { Command } from 'commander'
import { detectBreakingChanges, formatBreakingChanges } from '../../breaking-changes.js'
import { outputJson, outputJsonError } from '../../json-output.js'
import { printReport } from '../../ui/index.js'
import { createSpinner } from '../types.js'

export function register(program: Command): void {
  program
    .command('breaking-changes [compare-to]')
    .alias('breaking')
    .description('Detect potential breaking changes compared to a branch (default: main)')
    .option('-d, --dir <path>', 'Directory to analyze', '.')
    .option('--json', 'Output as JSON for CI/CD integration')
    .action(async (compareTo, options) => {
      const rootDir = path.resolve(options.dir)
      const compareRef = compareTo || 'main'

      const spinner = options.json ? null : createSpinner('Detecting breaking changes...')
      spinner?.start()

      try {
        const result = await detectBreakingChanges(rootDir, compareRef)
        spinner?.stop()

        // JSON output for CI/CD
        if (options.json) {
          outputJson('breaking-changes', result)
          return
        }

        const output = formatBreakingChanges(result)

        printReport(output)
      } catch (error) {
        spinner?.fail('Failed to detect breaking changes')
        if (options.json) {
          outputJsonError(
            'breaking-changes',
            error instanceof Error ? error.message : String(error)
          )
        }
        console.error(chalk.red(error instanceof Error ? error.message : String(error)))
      }
    })
}
