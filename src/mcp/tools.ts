/**
 * MCP Tool Registrations
 *
 * Registers all Specter tools with the MCP server.
 * Each tool exposes a specific analysis capability.
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import type { KnowledgeGraph } from '../graph/types.js'
import * as getArchaeology from '../tools/get-archaeology.js'
import * as getArchitecture from '../tools/get-architecture.js'
import * as getBusFactor from '../tools/get-bus-factor.js'
import * as getCallChain from '../tools/get-call-chain.js'
import * as getChangeCoupling from '../tools/get-change-coupling.js'
import * as getCodebaseSummary from '../tools/get-codebase-summary.js'
import * as getComplexityHotspots from '../tools/get-complexity-hotspots.js'
import * as getDeadCode from '../tools/get-dead-code.js'
import * as getFileHistory from '../tools/get-file-history.js'
import * as getFileRelationships from '../tools/get-file-relationships.js'
import * as getHealthTrends from '../tools/get-health-trends.js'
import * as getImpactAnalysis from '../tools/get-impact-analysis.js'
import * as getRiskScore from '../tools/get-risk-score.js'
import * as searchSymbols from '../tools/search-symbols.js'
import { executeTool, getGraph } from './core.js'

/** Every Specter tool reads the local graph and git history; none writes or calls out */
const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const

function text(body: string): CallToolResult {
  return { content: [{ type: 'text', text: body }] }
}

/** JSON results go out as text for older clients and as structuredContent for current ones */
function json(result: object): CallToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
    structuredContent: result as Record<string, unknown>,
  }
}

/**
 * Load the graph, then run the tool with a timeout and error logging. A thrown
 * error becomes an isError result in the SDK, carrying the message (for example
 * "Run 'specter scan' first").
 */
async function run(
  name: string,
  tool: (graph: KnowledgeGraph) => CallToolResult | Promise<CallToolResult>
): Promise<CallToolResult> {
  const graph = await getGraph()
  return executeTool(name, async () => tool(graph))
}

/**
 * Register all tools with the MCP server
 */
export function registerTools(server: McpServer): void {
  server.registerTool(
    'get_file_relationships',
    {
      title: 'File relationships',
      description:
        'Get imports, exports, and dependencies for a specific file. Returns what the file imports, what imports it, and what it exports.',
      inputSchema: {
        filePath: z.string().describe('Path to the file to analyze (relative to project root)'),
      },
      annotations: READ_ONLY,
    },
    (args) =>
      run('get_file_relationships', (graph) => json(getFileRelationships.execute(graph, args)))
  )

  server.registerTool(
    'get_complexity_hotspots',
    {
      title: 'Complexity hotspots',
      description:
        'Find the most complex functions and classes in the codebase. High complexity indicates code that may be difficult to understand or maintain.',
      inputSchema: {
        limit: z.number().optional().describe('Maximum number of hotspots to return (default: 10)'),
        threshold: z
          .number()
          .optional()
          .describe('Minimum complexity to be considered a hotspot (default: 10)'),
        includeFiles: z
          .boolean()
          .optional()
          .describe('Include file-level complexity (default: false)'),
      },
      annotations: READ_ONLY,
    },
    (args) =>
      run('get_complexity_hotspots', (graph) =>
        text(getComplexityHotspots.execute(graph, args).summary)
      )
  )

  server.registerTool(
    'get_codebase_summary',
    {
      title: 'Codebase summary',
      description:
        'Get high-level statistics and overview of the entire codebase including file count, lines of code, languages, complexity metrics, and top directories.',
      inputSchema: {},
      annotations: READ_ONLY,
    },
    () =>
      run('get_codebase_summary', (graph) => {
        const result = getCodebaseSummary.execute(graph)
        return text(`${result.personality}\n\n${result.summary}`)
      })
  )

  server.registerTool(
    'get_file_history',
    {
      title: 'File history',
      description:
        'Get git history and change patterns for a specific file including last modified date, commit count, contributors, and churn score.',
      inputSchema: {
        filePath: z.string().describe('Path to the file to analyze (relative to project root)'),
      },
      annotations: READ_ONLY,
    },
    (args) => run('get_file_history', (graph) => text(getFileHistory.execute(graph, args).summary))
  )

  server.registerTool(
    'get_dead_code',
    {
      title: 'Dead code',
      description:
        'Find exported symbols (functions, classes, variables) that are not imported anywhere in the codebase. These may be safe to remove.',
      inputSchema: {
        directory: z.string().optional().describe('Limit search to a specific directory'),
        limit: z.number().optional().describe('Maximum number of results (default: 20)'),
      },
      annotations: READ_ONLY,
    },
    (args) => run('get_dead_code', (graph) => text(getDeadCode.execute(graph, args).summary))
  )

  server.registerTool(
    'search_symbols',
    {
      title: 'Search symbols',
      description:
        'Search for functions, classes, interfaces, types, and other symbols by name. Supports partial and fuzzy matching.',
      inputSchema: {
        query: z.string().describe('Search query (supports partial matches)'),
        type: z
          .enum(['function', 'class', 'interface', 'type', 'variable', 'enum', 'all'])
          .optional()
          .describe('Filter by symbol type (default: all)'),
        limit: z.number().optional().describe('Maximum number of results (default: 20)'),
        exportedOnly: z
          .boolean()
          .optional()
          .describe('Only show exported symbols (default: false)'),
      },
      annotations: READ_ONLY,
    },
    (args) => run('search_symbols', (graph) => text(searchSymbols.execute(graph, args).summary))
  )

  server.registerTool(
    'get_call_chain',
    {
      title: 'Call chain',
      description:
        'Find the dependency path between two files or symbols. Answers "How does file A relate to file B?" or "What connects these two parts of the codebase?"',
      inputSchema: {
        from: z.string().describe('Starting file path or symbol name'),
        to: z.string().describe('Target file path or symbol name'),
        maxDepth: z.number().optional().describe('Maximum chain length to search (default: 5)'),
      },
      annotations: READ_ONLY,
    },
    (args) => run('get_call_chain', (graph) => text(getCallChain.execute(graph, args).summary))
  )

  server.registerTool(
    'get_architecture',
    {
      title: 'Architecture diagram',
      description:
        'Generate a visual ASCII diagram of the codebase architecture showing directory structure, file counts, and complexity indicators.',
      inputSchema: {
        style: z
          .enum(['tree', 'boxes', 'compact'])
          .optional()
          .describe(
            'Diagram style: tree (hierarchical), boxes (visual), or compact (bar chart). Default: boxes'
          ),
        maxDepth: z.number().optional().describe('Maximum directory depth to show (default: 3)'),
      },
      annotations: READ_ONLY,
    },
    (args) =>
      run('get_architecture', (graph) => {
        const result = getArchitecture.execute(graph, args)
        return text(`\`\`\`\n${result.diagram}\n\`\`\`\n\n${result.summary}`)
      })
  )

  server.registerTool(
    'get_change_coupling',
    {
      title: 'Change coupling',
      description:
        'Find files that frequently change together in git commits, revealing hidden dependencies not visible in import graphs. This discovers files that are logically coupled even without explicit imports.',
      inputSchema: {
        filePath: z.string().describe('Path to the file to analyze (relative to project root)'),
        minStrength: z
          .number()
          .optional()
          .describe('Minimum coupling strength 0-1 (default: 0.3, meaning 30% of commits)'),
        maxResults: z
          .number()
          .optional()
          .describe('Maximum number of coupled files to return (default: 10)'),
      },
      annotations: READ_ONLY,
    },
    (args) =>
      run('get_change_coupling', async (graph) =>
        text((await getChangeCoupling.execute(graph, args)).summary)
      )
  )

  server.registerTool(
    'get_impact_analysis',
    {
      title: 'Impact analysis',
      description:
        'Analyze the risk and impact of changing a file. Combines dependency graph, change coupling, complexity, and churn into a comprehensive risk score. Answers "what will break if I change this?"',
      inputSchema: {
        filePath: z
          .string()
          .describe('Path to the file you want to change (relative to project root)'),
        includeIndirect: z
          .boolean()
          .optional()
          .describe('Include indirect dependencies 2-3 hops away (default: true)'),
      },
      annotations: READ_ONLY,
    },
    (args) =>
      run('get_impact_analysis', async (graph) =>
        json(await getImpactAnalysis.execute(graph, args))
      )
  )

  server.registerTool(
    'get_bus_factor',
    {
      title: 'Bus factor',
      description:
        'Identify knowledge concentration risks - areas where too few people understand the code. Low bus factor = high risk if those people leave. Finds single-owner files and suggests knowledge sharing.',
      inputSchema: {
        directory: z.string().optional().describe('Limit analysis to a specific directory'),
        limit: z
          .number()
          .optional()
          .describe('Maximum number of risk areas to return (default: 15)'),
      },
      annotations: READ_ONLY,
    },
    (args) =>
      run('get_bus_factor', async (graph) =>
        text((await getBusFactor.execute(graph, args)).summary)
      )
  )

  server.registerTool(
    'get_archaeology',
    {
      title: 'Code archaeology',
      description:
        'Tell the story of how a file evolved over time. Code archaeology reveals rewrites, growth patterns, what approaches were tried and failed, and lessons encoded in commit history.',
      inputSchema: {
        filePath: z.string().describe('Path to the file to analyze (relative to project root)'),
        functionName: z
          .string()
          .optional()
          .describe('Specific function to focus on (searches commit messages)'),
      },
      annotations: READ_ONLY,
    },
    (args) =>
      run('get_archaeology', async (graph) =>
        text((await getArchaeology.execute(graph, args)).summary)
      )
  )

  server.registerTool(
    'get_health_trends',
    {
      title: 'Health trends',
      description:
        'Analyze how the codebase health has changed over time. Shows trends in complexity, hotspots, and overall health score with sparkline visualizations. Useful for tracking technical debt.',
      inputSchema: {
        period: z
          .enum(['day', 'week', 'month', 'all'])
          .optional()
          .describe('Time period to analyze: day, week, month, or all (default: all)'),
      },
      annotations: READ_ONLY,
    },
    (args) =>
      run('get_health_trends', async (graph) =>
        text((await getHealthTrends.execute(graph, args)).summary)
      )
  )

  server.registerTool(
    'get_risk_score',
    {
      title: 'Change risk score',
      description:
        'Analyze the risk of staged changes, a branch, or a specific commit. Evaluates multiple factors including files changed, complexity, dependencies, bus factor, and test coverage to provide an overall risk score and recommendations.',
      inputSchema: {
        staged: z.boolean().optional().describe('Analyze staged changes (default: true)'),
        branch: z.string().optional().describe('Compare against this branch (e.g., "main")'),
        commit: z.string().optional().describe('Analyze a specific commit hash'),
      },
      annotations: READ_ONLY,
    },
    (args) =>
      run('get_risk_score', async (graph) =>
        text((await getRiskScore.execute(graph, args)).summary)
      )
  )
}
