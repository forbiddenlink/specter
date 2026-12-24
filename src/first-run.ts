/**
 * First-Run Guided Experience
 *
 * Shows a curated summary and suggested commands when Specter is run
 * for the first time on a codebase (no .specter/ directory).
 */

import chalk from 'chalk'
import { generateComplexityReport } from './analyzers/complexity.js'
import { ensureGraph } from './auto-scan.js'
import { getGraphStats } from './graph/builder.js'
import { hasMeasuredCode } from './graph/languages.js'
import { graphExists } from './graph/persistence.js'
import type { KnowledgeGraph } from './graph/types.js'
import { healthScoreFromComplexity } from './health-score.js'

/**
 * Check if this is a first-run scenario (no existing graph).
 */
export async function isFirstRun(rootDir: string): Promise<boolean> {
  return !(await graphExists(rootDir))
}

/**
 * Run the first-time guided experience.
 * Returns true if the first-run flow was triggered, false otherwise.
 */
export async function runFirstTimeExperience(rootDir: string): Promise<boolean> {
  const firstRun = await isFirstRun(rootDir)
  if (!firstRun) return false

  console.log()
  console.log(chalk.bold.white('  First run. Scanning your code...'))
  console.log()

  const graph = await ensureGraph(rootDir)
  if (!graph) {
    console.log(chalk.red('  Could not scan codebase.'))
    return true
  }

  printCuratedSummary(graph)
  return true
}

/**
 * Print a curated summary box after first scan.
 */
function printCuratedSummary(graph: KnowledgeGraph): void {
  const stats = getGraphStats(graph)
  const report = generateComplexityReport(graph)
  const healthScore = healthScoreFromComplexity(report.averageComplexity)

  const topHotspot = report.hotspots[0]

  console.log()
  console.log(`  ${chalk.bold('Your codebase at a glance')}`)
  console.log(
    `  Health    ${hasMeasuredCode(graph) ? `${healthScore}/100` : 'not measured (TypeScript and JavaScript only)'}`
  )
  console.log(`  Files     ${stats.fileCount}`)
  console.log(`  Hotspots  ${report.hotspots.length}`)
  if (topHotspot) {
    console.log(
      `  Most complex: ${topHotspot.name} in ${topHotspot.filePath} (${topHotspot.complexity})`
    )
  }

  // Suggested next commands
  console.log()
  console.log(chalk.bold.white('  Try next:'))
  console.log(`${chalk.dim('    specter health')}      ${chalk.dim('Full health report')}`)
  console.log(`${chalk.dim('    specter hotspots')}    ${chalk.dim('Find problem areas')}`)
  console.log(`${chalk.dim('    specter ask "..."')}   ${chalk.dim('Ask about your code')}`)
  console.log()
}
