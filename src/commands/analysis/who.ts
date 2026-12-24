/**
 * Who command - find out who knows the most about a file
 */

import path from 'node:path'
import type { Command } from 'commander'
import { ensureGraph } from '../../auto-scan.js'
import { outputJson } from '../../json-output.js'
import { printReport } from '../../ui/index.js'
import { findExperts, formatWho } from '../../who.js'
import { createSpinner } from '../types.js'

export function register(program: Command): void {
  program
    .command('who <file>')
    .description('Find out who knows the most about a file')
    .option('-d, --dir <path>', 'Directory to analyze', '.')
    .option('--json', 'Output as JSON for CI/CD integration')
    .action(async (file: string, options) => {
      const rootDir = path.resolve(options.dir)

      const spinner = options.json ? null : createSpinner('Finding experts...')
      spinner?.start()

      const graph = await ensureGraph(rootDir, { json: options.json })
      if (!graph) return

      const result = await findExperts(rootDir, file, graph)
      spinner?.stop()

      // JSON output for CI/CD
      if (options.json) {
        outputJson('who', result)
        return
      }

      const output = formatWho(result)

      printReport(output)
    })
}
