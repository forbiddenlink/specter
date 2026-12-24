/**
 * Ask command - Natural language Q&A with personality
 */

import path from 'node:path'
import type { Command } from 'commander'
import { askCodebase, formatAsk } from '../../ask.js'
import { showNextSteps } from '../../cli-utils.js'
import { loadGraph } from '../../graph/persistence.js'
import { outputJson, outputJsonError } from '../../json-output.js'
import type { PersonalityMode } from '../../personality/types.js'
import { printReport } from '../../ui/index.js'
import { createSpinner } from '../types.js'

export function register(program: Command): void {
  program
    .command('ask <question>')
    .description('Ask questions about your codebase in natural language')
    .option('-d, --dir <path>', 'Directory to analyze', '.')
    .option(
      '-p, --personality <mode>',
      'Output personality: default, mentor, critic, historian, cheerleader, minimalist, noir, therapist, roast, dramatic, ghost, executive, zen, pirate, motivational, sage, hacker, poet, valley',
      'default'
    )
    .option('--json', 'Output as JSON for CI/CD integration')
    .addHelpText(
      'after',
      `
Examples:
  $ specter ask "What does this codebase do?"
  $ specter ask "Where is authentication handled?"
  $ specter ask "Why is src/api.ts so complex?" --personality mentor
  $ specter ask "Tell me about the architecture" --personality minimalist`
    )
    .action(async (question, options) => {
      const rootDir = path.resolve(options.dir)
      const personality = options.personality as PersonalityMode

      const spinner = options.json ? null : createSpinner('Thinking...')
      spinner?.start()

      const graph = await loadGraph(rootDir)

      if (!graph) {
        if (options.json) {
          outputJsonError('ask', 'No graph found. Run `specter scan` first.')
        }
        spinner?.fail('No graph found. Run `specter scan` first.')
        return
      }

      const result = await askCodebase(question, rootDir, graph, { personality })
      spinner?.stop()

      // JSON output for CI/CD
      if (options.json) {
        outputJson(
          'ask',
          {
            question,
            answer: result.answer,
            confidence: result.confidence,
            relevantFiles: result.relevantFiles,
          },
          { personality }
        )
        return
      }

      printReport(formatAsk(result))

      // Show next steps suggestions
      if (!options.json) {
        const suggestions = [
          {
            description: 'Get a full health report',
            command: 'specter health',
          },
          {
            description: 'Find complexity hotspots',
            command: 'specter hotspots',
          },
          {
            description: 'Get refactoring suggestions',
            command: 'specter fix',
          },
        ]

        // Add context-specific suggestion based on question
        const lowerQ = question.toLowerCase()
        if (lowerQ.includes('complex') || lowerQ.includes('refactor')) {
          suggestions.unshift({
            description: 'See who knows these files best',
            command: 'specter who',
          })
        } else if (lowerQ.includes('test') || lowerQ.includes('coverage')) {
          suggestions.unshift({
            description: 'Analyze test impact',
            command: 'specter predict',
          })
        }

        showNextSteps(suggestions)
      }
    })
}
