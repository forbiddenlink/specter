/**
 * Compare command - branch health comparison
 */

import path from 'node:path'
import type { Command } from 'commander'
import { ensureGraph } from '../../auto-scan.js'
import { compareBranches, formatCompare } from '../../compare.js'
import { outputJson } from '../../json-output.js'
import type { PersonalityMode } from '../../personality/types.js'
import { printReport } from '../../ui/index.js'
import { createSpinner } from '../types.js'

export function register(program: Command): void {
  program
    .command('compare [branch]')
    .description('Compare health between current branch and another branch (default: main)')
    .option('-d, --dir <path>', 'Directory to analyze', '.')
    .option(
      '-p, --personality <mode>',
      'Output personality: mentor, critic, roast, cheerleader, executive',
      'default'
    )
    .option('--exit-code', 'Exit with code 1 if health decreased significantly')
    .option('--json', 'Output as JSON for CI/CD integration')
    .action(async (branch: string | undefined, options) => {
      const rootDir = path.resolve(options.dir)
      const compareBranch = branch || 'main'
      const personality = options.personality as PersonalityMode

      if (!(await ensureGraph(rootDir, { json: options.json, measured: true }))) return

      const spinner = options.json ? null : createSpinner(`Comparing with ${compareBranch}...`)
      spinner?.start()

      const result = await compareBranches(rootDir, compareBranch)
      spinner?.stop()

      // JSON output for CI/CD
      if (options.json) {
        outputJson('compare', result, { personality, compareBranch })
        if (options.exitCode && result.riskLevel === 'danger') {
          process.exit(1)
        }
        return
      }

      const output = formatCompare(result, personality)

      printReport(output)

      // Exit with error code if health decreased significantly
      if (options.exitCode && result.riskLevel === 'danger') {
        process.exit(1)
      }
    })
}
