/**
 * Drift command - Code drift detection
 */

import path from 'node:path'
import type { Command } from 'commander'
import { ensureGraph } from '../../auto-scan.js'
import { showNextSteps } from '../../cli-utils.js'
import { detectDrift, formatDrift } from '../../drift.js'
import { outputJson } from '../../json-output.js'
import { printReport } from '../../ui/index.js'
import { createSpinner } from '../types.js'

export function register(program: Command): void {
  program
    .command('drift')
    .description('Detect code drift - duplicate patterns that have diverged')
    .option('-d, --dir <path>', 'Directory to analyze', '.')
    .option('--threshold <n>', 'Similarity threshold (0-100)', '70')
    .option('--json', 'Output as JSON for CI/CD integration')
    .action(async (options) => {
      const rootDir = path.resolve(options.dir)

      const spinner = options.json ? null : createSpinner('Detecting code drift...')
      spinner?.start()

      const graph = await ensureGraph(rootDir, { json: options.json, measured: true })
      if (!graph) {
        spinner?.stop()
        return
      }

      const result = await detectDrift(rootDir, graph)
      spinner?.stop()

      // JSON output for CI/CD
      if (options.json) {
        outputJson('drift', {
          violations: result.violations,
          score: result.score,
          summary: result.summary,
        })
        return
      }

      const output = formatDrift(result)

      printReport(output)

      const suggestions = [
        { description: 'Find hidden coupling between drifted files', command: 'specter coupling' },
        { description: 'See architecture diagram', command: 'specter diagram' },
        { description: 'Get fix suggestions', command: 'specter fix' },
      ]
      showNextSteps(suggestions)
    })
}
