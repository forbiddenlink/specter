/**
 * Knowledge Map command - team expertise heatmap
 */

import path from 'node:path'
import type { Command } from 'commander'
import { loadGraph } from '../../graph/persistence.js'
import { outputJson, outputJsonError } from '../../json-output.js'
import { formatKnowledgeMap, generateKnowledgeMap } from '../../knowledge-map.js'
import { printReport } from '../../ui/index.js'
import { createSpinner } from '../types.js'

export function register(program: Command): void {
  program
    .command('knowledge-map')
    .alias('kmap')
    .description('Generate a team expertise heatmap')
    .option('-d, --dir <path>', 'Directory to analyze', '.')
    .option('--json', 'Output as JSON for CI/CD integration')
    .action(async (options) => {
      const rootDir = path.resolve(options.dir)

      const spinner = options.json ? null : createSpinner('Mapping team expertise...')
      spinner?.start()

      const graph = await loadGraph(rootDir)

      if (!graph) {
        spinner?.fail('No graph found. Run `specter scan` first.')
        if (options.json) {
          outputJsonError('knowledge-map', 'No graph found. Run `specter scan` first.')
        }
        return
      }

      const result = await generateKnowledgeMap(graph, rootDir)
      spinner?.stop()

      // JSON output for CI/CD
      if (options.json) {
        outputJson('knowledge-map', result)
        return
      }

      const output = formatKnowledgeMap(result)

      printReport(output)
    })
}
