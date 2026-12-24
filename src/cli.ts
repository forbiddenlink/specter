#!/usr/bin/env node

/**
 * Specter CLI
 *
 * Command-line interface for scanning codebases and managing
 * the knowledge graph.
 */

import { readFileSync } from 'node:fs'
import cfonts from 'cfonts'
import chalk from 'chalk'
import { Command, type ParseOptions } from 'commander'
import gradient from 'gradient-string'

// Import global CLI utilities
import { setGlobalOptions, suggestCommand } from './cli-utils.js'
// Import modular command registration
import { registerAllCommands } from './commands/index.js'
// Import first-run experience
import { runFirstTimeExperience } from './first-run.js'
// Initialize telemetry
import { initTelemetry } from './lib/telemetry.js'
import { stripEmoji } from './ui/index.js'

void initTelemetry()

// Read from package.json so the banner and --version cannot drift from the release
const VERSION: string = (
  JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf-8')) as {
    version: string
  }
).version

const program = new Command()

// --no-emoji and NO_COLOR (https://no-color.org) both ask for plain text
if (process.argv.includes('--no-emoji') || process.env['NO_COLOR']) {
  const write = console.log.bind(console)
  console.log = (...args: unknown[]) =>
    write(...args.map((arg) => (typeof arg === 'string' ? stripEmoji(arg) : arg)))
}

function reportUnknownCommand(name: string): never {
  const names = program.commands.map((cmd) => cmd.name())
  const suggestion = suggestCommand(name, names)
  console.error(chalk.red(`Unknown command: ${name}`))
  console.error(
    suggestion ? `Did you mean: specter ${suggestion}` : 'Run specter --help to see every command.'
  )
  process.exit(1)
}

// Global accessibility flag - can also be set via environment variable
export const isAccessibleMode = process.env['SPECTER_ACCESSIBLE'] === 'true'

/**
 * ASCII banner for Specter CLI
 * Uses cfonts chrome font for a striking 3D metallic effect
 */
function printBanner(): void {
  if (process.stdout.isTTY) {
    cfonts.say('Specter', {
      font: 'chrome',
      colors: ['#9b59b6', '#6c5ce7', '#a29bfe'],
      space: false,
    })
  } else {
    // Fallback for non-TTY (CI, piped output)
    const specterGradient = gradient(['#9b59b6', '#6c5ce7', '#a29bfe'])
    console.log(specterGradient('  SPECTER'))
  }
  console.log(chalk.dim('        Give your codebase a voice'))
  console.log()
}

/**
 * Print version with banner
 */
function printVersion(): void {
  printBanner()
  console.log(chalk.dim(`  v${VERSION}`))
  console.log()
}

// Check for version flag early to show banner
const hasVersionFlag = process.argv.includes('-V') || process.argv.includes('--version')

if (hasVersionFlag) {
  printVersion()
  process.exit(0)
}

// Set up global options before command registration
program.option('--accessible', 'Enable accessibility mode (color-blind friendly)')
program.option('-q, --quiet', 'Suppress non-essential output (useful for CI/CD)')
program.option('--no-emoji', 'Disable emoji in output')

program
  .name('specter')
  .description('Give your codebase a voice. Build a knowledge graph and talk to your code.')
  .version(VERSION)
  .showSuggestionAfterError(true)
  .showHelpAfterError('(add --help for additional information)')
  .allowExcessArguments()
  .action(async () => {
    // Default action when no subcommand is given
    const unknown = program.args[0]
    if (unknown) reportUnknownCommand(unknown)

    const rootDir = process.cwd()
    const didFirstRun = await runFirstTimeExperience(rootDir)
    if (!didFirstRun) {
      // Not first run — show banner + help (existing behavior)
      printBanner()
      program.outputHelp()
    }
  })

// Capture global options after parsing
const originalParse = program.parse.bind(program)
program.parse = (argv?: readonly string[], parseOptions?: ParseOptions): Command => {
  const result = originalParse(argv, parseOptions)
  const opts = program.opts()

  // Update global options for use by all commands
  setGlobalOptions({
    quiet: opts['quiet'] || false,
    noEmoji: opts['emoji'] === false,
    accessible: opts['accessible'] || isAccessibleMode,
  })

  return result
}

// Register all modular commands
registerAllCommands(program)

program.parse()
