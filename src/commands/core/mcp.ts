/**
 * mcp command - start the MCP server on stdio
 *
 * MCP Registry clients launch an npm package through its default bin
 * (`npx @purplegumdropz/specter mcp`), which is this CLI, not `specter-mcp`.
 */

import type { Command } from 'commander'

export function register(program: Command): void {
  program
    .command('mcp')
    .description('Start the Specter MCP server on stdio (same as specter-mcp)')
    .action(async () => {
      await import('../../index.js')
    })
}
