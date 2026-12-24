/**
 * Bus Factor command - Surface bus factor risks prominently
 */

import path from 'node:path'
import type { Command } from 'commander'
import { ensureGraph } from '../../auto-scan.js'
import { analyzeBusFactor, formatBusFactor } from '../../bus-factor.js'
import { showNextSteps } from '../../cli-utils.js'
import { outputJson } from '../../json-output.js'
import { printReport } from '../../ui/index.js'
import { createSpinner } from '../types.js'

export function register(program: Command): void {
  program
    .command('bus-factor')
    .alias('bus')
    .description(
      'Surface bus factor risks - which parts of the codebase are at risk if someone leaves'
    )
    .option('-d, --dir <path>', 'Directory to analyze', '.')
    .option('--critical-only', 'Only show critical risks')
    .option('--json', 'Output as JSON for CI/CD integration')
    .addHelpText(
      'after',
      `
Examples:
  $ specter bus-factor
  $ specter bus-factor --critical-only
  $ specter bus-factor --json | jq '.data.risks[] | select(.criticality=="critical")'
  
Use this to identify knowledge silos and plan knowledge sharing sessions.
`
    )
    .action(async (options) => {
      const rootDir = path.resolve(options.dir)

      const spinner = options.json ? null : createSpinner('Analyzing bus factor risks...')
      spinner?.start()

      const graph = await ensureGraph(rootDir, { json: options.json })
      if (!graph) return

      const result = await analyzeBusFactor(graph, {
        criticalOnly: options.criticalOnly,
      })
      spinner?.stop()

      // JSON output for CI/CD
      if (options.json) {
        outputJson('bus-factor', {
          overallBusFactor: result.overallBusFactor,
          riskLevel: result.riskLevel,
          risks: result.risks,
          summary: result.summary,
          recommendations: result.recommendations,
        })
        return
      }

      const output = formatBusFactor(result)

      printReport(output)

      // Show next steps suggestions
      if (!options.json) {
        const suggestions = [
          {
            description: 'See who worked on specific files',
            command: 'specter who',
          },
          {
            description: 'Visualize knowledge distribution',
            command: 'specter knowledge-map',
          },
          {
            description: 'Get reviewer recommendations',
            command: 'specter reviewers',
          },
        ]
        showNextSteps(suggestions)
      }
    })
}
