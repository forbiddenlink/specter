/**
 * Badge command - write a shareable health badge (SVG) for the README
 */

import fs from 'node:fs'
import path from 'node:path'
import chalk from 'chalk'
import type { Command } from 'commander'
import { generateComplexityReport } from '../../analyzers/complexity.js'
import { ensureGraph } from '../../auto-scan.js'
import { buildEndpointJson, buildMarkdownSnippet, buildSvgBadge } from '../../badge.js'
import { healthScoreFromComplexity } from '../../health-score.js'

export function register(program: Command): void {
  program
    .command('badge')
    .description('Write a shareable health badge (SVG) for your README')
    .option('-d, --dir <path>', 'Directory to analyze', '.')
    .option('-o, --out <file>', 'SVG output file', 'specter-health.svg')
    .option('--endpoint [file]', 'Also write a shields.io endpoint JSON file')
    .addHelpText(
      'after',
      `
Examples:
  $ specter badge
  $ specter badge --out docs/health.svg
  $ specter badge --endpoint specter-health.json`
    )
    .action(async (options) => {
      const rootDir = path.resolve(options.dir)
      const graph = await ensureGraph(rootDir, { measured: true })
      if (!graph) return

      const report = generateComplexityReport(graph)
      const score = healthScoreFromComplexity(report.averageComplexity)

      const svgPath = path.resolve(options.out)
      fs.mkdirSync(path.dirname(svgPath), { recursive: true })
      fs.writeFileSync(svgPath, buildSvgBadge(score))
      console.log(chalk.green(`Wrote ${options.out} (health ${Math.round(score)})`))

      if (options.endpoint) {
        const epFile =
          typeof options.endpoint === 'string' ? options.endpoint : 'specter-health.json'
        const epPath = path.resolve(epFile)
        fs.mkdirSync(path.dirname(epPath), { recursive: true })
        fs.writeFileSync(epPath, `${JSON.stringify(buildEndpointJson(score), null, 2)}\n`)
        console.log(chalk.green(`Wrote ${epFile}`))
      }

      console.log('')
      console.log('Add this to your README:')
      console.log(buildMarkdownSnippet(options.out))
    })
}
