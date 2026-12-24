/**
 * Scan command - builds the knowledge graph
 */

import path from 'node:path'
import chalk from 'chalk'
import type { Command } from 'commander'
import { showNextSteps } from '../../cli-utils.js'
import {
  type BuildOptions,
  buildKnowledgeGraph,
  getGraphStats,
  updateGraphIncremental,
} from '../../graph/builder.js'
import { getChangedFiles } from '../../graph/changes.js'
import { hasMeasuredCode } from '../../graph/languages.js'
import { graphExists, isGraphStale, loadTrustedGraph, saveGraph } from '../../graph/persistence.js'
import { healthScoreFromComplexity } from '../../health-score.js'
import { outputJson } from '../../json-output.js'
import { acquireScanLock, releaseScanLock } from '../../scan-lock.js'
import { createSpinner } from '../types.js'

export function register(program: Command): void {
  program
    .command('scan')
    .alias('s')
    .description('Scan the codebase and build the knowledge graph')
    .option('-d, --dir <path>', 'Directory to scan', '.')
    .option('--no-git', 'Skip git history analysis')
    .option('-f, --force', 'Force rescan even if graph exists')
    .option('-q, --quiet', 'Minimal output')
    .option('-v, --verbose', 'Show detailed progress (file names being analyzed)')
    .option('--json', 'Output as JSON for CI/CD integration')
    .addHelpText(
      'after',
      `
Examples:
  $ specter scan
  $ specter s --force
  $ specter scan --dir ./my-project
  $ specter s --quiet --json | jq '.data'`
    )
    .action(async (options) => {
      const rootDir = path.resolve(options.dir)
      const projectName = path.basename(rootDir)
      const quiet = options.quiet || options.json

      const spinner = options.json ? null : createSpinner('Initializing...').start()

      try {
        // Check if graph already exists and is fresh
        // A graph this machine did not write (one shipped in the repo) is always rebuilt
        const trusted = options.force ? null : await loadTrustedGraph(rootDir)
        if (trusted && (await graphExists(rootDir))) {
          const isStale = await isGraphStale(rootDir)
          if (!isStale) {
            spinner?.info('I already know this codebase. Use --force to rescan.')
            return
          }
          if (spinner) spinner.text = 'My memory is stale, relearning...'
        }

        // Acquire scan lock to prevent concurrent graph corruption
        if (!options.force) {
          const lockAcquired = await acquireScanLock(rootDir)
          if (!lockAcquired) {
            spinner?.fail('Another scan is already running. Use --force to override.')
            process.exit(1)
          }
        }

        // Incremental when we have a graph that knows its commit; full scan otherwise
        const existing = trusted
        const changedFiles = existing ? await getChangedFiles(rootDir, existing) : null

        const buildOptions: BuildOptions = {
          rootDir,
          includeGitHistory: options.git !== false,
          onProgress: (phase, completed, total, currentFile) => {
            if (phase === 'Analyzing AST' && total > 1) {
              // Create a progress bar
              const barWidth = 25
              const progress = completed / total
              const filled = Math.round(progress * barWidth)
              const empty = barWidth - filled
              const bar = chalk.green('█'.repeat(filled)) + chalk.dim('░'.repeat(empty))
              const percent = Math.round(progress * 100)

              if (spinner) {
                if (options.verbose && currentFile) {
                  spinner.text = `Learning... ${bar} ${percent}% - ${currentFile}`
                } else {
                  spinner.text = `Learning about myself... ${bar} ${percent}% (${completed}/${total})`
                }
              }
            } else if (spinner) {
              if (phase === 'Building import graph') {
                spinner.text = 'Mapping my connections...'
              } else if (phase === 'Analyzing git history') {
                spinner.text = 'Reading my history...'
              } else if (total > 1) {
                spinner.text = `${phase}... ${completed}/${total}`
              } else {
                spinner.text = `${phase}...`
              }
            }
          },
        }

        const result =
          existing && changedFiles
            ? await updateGraphIncremental(existing, changedFiles, buildOptions)
            : await buildKnowledgeGraph(buildOptions)

        // Save the graph
        await saveGraph(result.graph, rootDir)

        if (existing && changedFiles) {
          spinner?.succeed(
            chalk.bold(
              `Updated ${changedFiles.length} changed file${changedFiles.length === 1 ? '' : 's'} in ${(result.graph.metadata.scanDurationMs / 1000).toFixed(1)}s`
            )
          )
        } else {
          spinner?.succeed(chalk.bold('I am awake!'))
        }

        // Print summary with personality
        const stats = getGraphStats(result.graph)
        const healthScore = hasMeasuredCode(result.graph)
          ? healthScoreFromComplexity(stats.avgComplexity)
          : null

        // JSON output for CI/CD
        if (options.json) {
          outputJson('scan', {
            projectName,
            ...stats,
            healthScore,
            mode: existing && changedFiles ? 'incremental' : 'full',
            changedFiles: changedFiles?.length,
            errors: result.errors.map((e) => ({ file: e.file, error: e.error })),
          })
          return
        }

        if (!quiet) {
          const row = (label: string, value: string) => console.log(`  ${label.padEnd(12)}${value}`)
          console.log()
          console.log(`  ${chalk.bold(`I am ${projectName}`)}`)
          row('Files', String(stats.fileCount))
          row('Lines', stats.totalLines.toLocaleString())
          row('Symbols', String(stats.nodeCount - stats.fileCount))
          row('Links', String(stats.edgeCount))
          row(
            'Health',
            healthScore === null
              ? 'not measured (TypeScript and JavaScript only)'
              : `${healthScore}/100`
          )

          // Languages
          console.log()
          const langs = Object.entries(stats.languages)
            .map(([lang, count]) => `${lang}: ${count}`)
            .join(', ')
          console.log(chalk.dim(`  Languages: ${langs}`))
          console.log(chalk.dim(`  Scanned in ${(stats.scanDurationMs / 1000).toFixed(1)}s`))
        }

        // Show errors/warnings (keep these concise)
        if (result.errors.length > 0) {
          console.log()
          console.log(chalk.bold.red(`  ${result.errors.length} files I couldn't understand`))
          for (const error of result.errors.slice(0, 3)) {
            console.log(chalk.dim(`  ${error.file}`))
          }
          if (result.errors.length > 3) {
            console.log(chalk.dim(`  ... and ${result.errors.length - 3} more`))
          }
        }

        // Show next steps suggestions
        if (!quiet) {
          const suggestions = [
            {
              description: 'What to check before you edit a file',
              command: 'specter brief <file>',
            },
            {
              description: 'How often those warnings were right here',
              command: 'specter backtest',
            },
            ...(hasMeasuredCode(result.graph)
              ? [
                  {
                    description: 'See your codebase health report',
                    command: 'specter health',
                  },
                  {
                    description: 'Find the most problematic files',
                    command: 'specter hotspots',
                  },
                ]
              : [{ description: 'Find files that change together', command: 'specter coupling' }]),
            {
              description: 'Open interactive dashboard',
              command: 'specter dashboard',
            },
          ]
          console.log()
          showNextSteps(suggestions)
        }
      } catch (error) {
        spinner?.fail('Failed to awaken')
        console.error(chalk.red(error instanceof Error ? error.message : String(error)))
        process.exit(1)
      } finally {
        if (!options.force) {
          await releaseScanLock(rootDir)
        }
      }
    })
}
