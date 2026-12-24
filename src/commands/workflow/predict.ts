/**
 * Predict command - PR impact prediction
 */

import path from 'node:path'
import type { Command } from 'commander'
import { loadGraph } from '../../graph/persistence.js'
import { outputJson, outputJsonError } from '../../json-output.js'
import { formatPrediction, generatePrediction } from '../../predict.js'
import { printReport } from '../../ui/index.js'
import { createSpinner } from '../types.js'

export function register(program: Command): void {
  program
    .command('predict')
    .description('Predict impact of staged changes before creating a PR')
    .option('-d, --dir <path>', 'Directory to analyze', '.')
    .option('-b, --branch <branch>', 'Compare the current branch against a base branch')
    .option('--json', 'Output as JSON for CI/CD integration')
    .action(async (options) => {
      const rootDir = path.resolve(options.dir)

      const spinner = options.json ? null : createSpinner('Analyzing staged changes...')
      spinner?.start()

      const graph = await loadGraph(rootDir)

      if (!graph) {
        spinner?.fail('No graph found. Run `specter scan` first.')
        if (options.json) {
          outputJsonError('predict', 'No graph found. Run `specter scan` first.')
        }
        return
      }

      let prediction: Awaited<ReturnType<typeof generatePrediction>>
      try {
        prediction = await generatePrediction(rootDir, graph, { baseBranch: options.branch })
      } catch (error) {
        // Fail closed: an unreadable diff must not look like a low-risk PR
        const message = `Could not compute changes: ${error instanceof Error ? error.message : String(error)}`
        spinner?.fail(message)
        if (options.json) {
          outputJsonError('predict', message)
        }
        process.exitCode = 1
        return
      }
      spinner?.stop()

      // JSON output for CI/CD
      if (options.json) {
        outputJson('predict', prediction)
        return
      }

      const output = formatPrediction(prediction)

      printReport(output)
    })
}
