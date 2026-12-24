/**
 * Why command - explain why a file exists
 */

import path from 'node:path'
import type { Command } from 'commander'
import { ensureGraph } from '../../auto-scan.js'
import { outputJson } from '../../json-output.js'
import { printReport } from '../../ui/index.js'
import { explainWhy, formatWhy } from '../../why.js'
import { createSpinner } from '../types.js'

export function register(program: Command): void {
  program
    .command('why <file>')
    .description('Explain why a file exists based on history, comments, and patterns')
    .option('-d, --dir <path>', 'Directory to analyze', '.')
    .option('--json', 'Output as JSON for CI/CD integration')
    .action(async (file: string, options) => {
      const rootDir = path.resolve(options.dir)

      const spinner = options.json ? null : createSpinner('Analyzing file purpose...')
      spinner?.start()

      const graph = await ensureGraph(rootDir, { json: options.json })
      if (!graph) return

      const result = await explainWhy(rootDir, file, graph)
      spinner?.stop()

      // JSON output for CI/CD
      if (options.json) {
        outputJson('why', result)
        return
      }

      const output = formatWhy(result)

      printReport(output)
    })
}
