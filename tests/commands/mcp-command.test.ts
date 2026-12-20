import { Command } from 'commander'
import { describe, expect, it } from 'vitest'
import { register } from '../../src/commands/core/mcp.js'

describe('specter mcp', () => {
  it('registers an mcp subcommand for registry clients that launch the default bin', () => {
    const program = new Command()
    register(program)
    const mcp = program.commands.find((c) => c.name() === 'mcp')
    expect(mcp?.description()).toContain('MCP server')
  })
})
