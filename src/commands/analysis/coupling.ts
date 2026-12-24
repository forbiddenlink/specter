/**
 * Coupling command - Hidden coupling discovery
 */

import path from 'node:path'
import type { Command } from 'commander'
import { ensureGraph } from '../../auto-scan.js'
import { showNextSteps } from '../../cli-utils.js'
import { analyzeCoupling, formatCoupling } from '../../coupling.js'
import { outputJson } from '../../json-output.js'
import { printReport } from '../../ui/index.js'
import { createSpinner } from '../types.js'

export function register(program: Command): void {
  program
    .command('coupling')
    .alias('couple')
    .description('Find hidden couplings - files that change together but have no direct dependency')
    .option('-d, --dir <path>', 'Directory to analyze', '.')
    .option('--hidden-only', 'Only show hidden couplings (no expected couplings)')
    .option('--min-strength <n>', 'Minimum coupling strength (0-100)', '30')
    .option('--json', 'Output as JSON for CI/CD integration')
    .addHelpText(
      'after',
      `
Examples:
  $ specter coupling
  $ specter coupling --hidden-only
  $ specter coupling --min-strength 50
  $ specter coupling --json | jq '.data.pairs[] | select(.couplingStrength > 70)'
  
Hidden couplings reveal missing abstractions and architectural issues.
`
    )
    .action(async (options) => {
      const rootDir = path.resolve(options.dir)

      const spinner = options.json ? null : createSpinner('Analyzing coupling patterns...')
      spinner?.start()

      const graph = await ensureGraph(rootDir, { json: options.json })
      if (!graph) return

      const result = await analyzeCoupling(rootDir, graph, {
        hiddenOnly: options.hiddenOnly,
        minStrength: parseInt(options.minStrength, 10),
      })
      spinner?.stop()

      // JSON output for CI/CD
      if (options.json) {
        outputJson('coupling', {
          pairs: result.pairs,
          hiddenCouplings: result.hiddenCouplings,
          expectedCouplings: result.expectedCouplings,
          suspiciousCouplings: result.suspiciousCouplings,
          unknownCouplings: result.unknownCouplings,
          recommendations: result.recommendations,
        })
        return
      }

      const output = formatCoupling(result)

      printReport(output)

      // Show next steps suggestions
      if (!options.json) {
        const suggestions = [
          {
            description: 'Visualize architectural dependencies',
            command: 'specter diagram',
          },
          {
            description: 'Find circular dependencies',
            command: 'specter cycles',
          },
          {
            description: 'See files that change together',
            command: 'specter drift',
          },
          {
            description: 'Get refactoring suggestions',
            command: 'specter fix',
          },
        ]
        showNextSteps(suggestions)
      }
    })
}
