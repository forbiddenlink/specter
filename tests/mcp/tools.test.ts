import { describe, expect, it, vi } from 'vitest'

vi.mock('../../src/mcp/core.js', () => ({
  executeTool: vi.fn((_name: string, executor: () => Promise<unknown>) => executor()),
  getGraph: vi.fn(async () => ({})),
}))

vi.mock('../../src/tools/get-impact-analysis.js', () => ({
  execute: vi.fn(),
}))

import { getGraph } from '../../src/mcp/core.js'
import { registerTools } from '../../src/mcp/tools.js'
import * as getImpactAnalysis from '../../src/tools/get-impact-analysis.js'

interface ToolResult {
  content: Array<{ text: string }>
  structuredContent?: Record<string, unknown>
}

interface RegisteredTool {
  name: string
  config: { title?: string; annotations?: Record<string, unknown> }
  handler: (args: Record<string, unknown>) => Promise<ToolResult>
}

function register(): RegisteredTool[] {
  const tools: RegisteredTool[] = []
  const server = {
    registerTool: (
      name: string,
      config: RegisteredTool['config'],
      handler: RegisteredTool['handler']
    ) => tools.push({ name, config, handler }),
  }
  registerTools(server as never)
  return tools
}

describe('MCP tool registration', () => {
  it('marks every tool read-only and closed-world, with a title', () => {
    const tools = register()
    expect(tools).toHaveLength(14)
    for (const tool of tools) {
      expect(tool.config.title, tool.name).toBeTruthy()
      expect(tool.config.annotations, tool.name).toEqual({
        readOnlyHint: true,
        openWorldHint: false,
      })
    }
  })

  it('surfaces a missing graph as a thrown error the SDK turns into isError', async () => {
    vi.mocked(getGraph).mockRejectedValueOnce(
      new Error("No knowledge graph found. Run 'specter scan' first.")
    )
    const tool = register().find((t) => t.name === 'get_impact_analysis')
    await expect(tool!.handler({ filePath: 'src/a.ts' })).rejects.toThrow('specter scan')
  })
})

describe('MCP impact analysis', () => {
  it('returns structured evidence that an agent can use to explain risk', async () => {
    const impact = {
      filePath: 'src/auth.ts',
      found: true,
      riskScore: 82,
      riskLevel: 'high' as const,
      directDependents: ['src/app.ts'],
      indirectDependents: ['src/page.tsx'],
      historicalCoChangers: ['src/auth.test.ts'],
      hiddenDependencies: ['src/session.ts'],
      complexity: 22,
      factors: { dependencyScore: 50, couplingScore: 75, complexityScore: 90, churnScore: 60 },
      recommendations: ['Add focused tests before changing this file.'],
      summary: 'High impact.',
    }
    vi.mocked(getImpactAnalysis.execute).mockReturnValue(impact as never)

    const impactTool = register().find((tool) => tool.name === 'get_impact_analysis')
    const result = await impactTool!.handler({ filePath: 'src/auth.ts' })

    expect(JSON.parse(result.content[0]!.text)).toMatchObject({
      riskScore: 82,
      directDependents: ['src/app.ts'],
      hiddenDependencies: ['src/session.ts'],
      recommendations: ['Add focused tests before changing this file.'],
    })
    expect(result.structuredContent).toEqual(impact)
  })
})
