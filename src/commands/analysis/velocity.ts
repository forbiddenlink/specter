/**
 * Velocity command - Team velocity metrics
 */

import path from 'node:path'
import type { Command } from 'commander'
import { ensureGraph } from '../../auto-scan.js'
import { showNextSteps } from '../../cli-utils.js'
import { outputJson } from '../../json-output.js'
import { printReport } from '../../ui/index.js'
import { analyzeVelocity, formatVelocity } from '../../velocity.js'
import { createSpinner } from '../types.js'

export function register(program: Command): void {
  program
    .command('velocity')
    .description('Analyze team velocity and productivity metrics')
    .option('-d, --dir <path>', 'Directory to analyze', '.')
    .option('--since <period>', 'Time period to analyze', '30 days ago')
    .option('--json', 'Output as JSON for CI/CD integration')
    .action(async (options) => {
      const rootDir = path.resolve(options.dir)

      const spinner = options.json ? null : createSpinner('Analyzing velocity...')
      spinner?.start()

      const graph = await ensureGraph(rootDir, { json: options.json, measured: true })
      if (!graph) {
        spinner?.stop()
        return
      }

      const result = await analyzeVelocity(rootDir, graph)
      spinner?.stop()

      // JSON output for CI/CD
      if (options.json) {
        outputJson('velocity', result)
        return
      }

      const output = formatVelocity(result)

      printReport(output)

      const suggestions = [
        { description: 'See where complexity is concentrated', command: 'specter hotspots' },
        { description: 'Track project trajectory', command: 'specter trajectory' },
        { description: 'Generate full report', command: 'specter report' },
      ]
      showNextSteps(suggestions)
    })
}
