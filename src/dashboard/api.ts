/**
 * Dashboard REST API
 *
 * Two endpoints: the file list, and the change-risk brief for one file. Both use the
 * same thresholds as the brief an agent reads, so the page and the hook always agree.
 */

import fs from 'node:fs'
import path from 'node:path'
import type { FastifyInstance } from 'fastify'
import { loadGraph } from '../graph/persistence.js'
import { buildFileBrief, isMeasured, renderAgentBrief, trustedPartners } from '../risk/brief.js'

const NO_GRAPH = 'No scan found. Run: specter scan'

export function registerApiRoutes(app: FastifyInstance, rootDir: string): void {
  app.get('/api/files', async (_request, reply) => {
    const graph = await loadGraph(rootDir)
    if (!graph) return reply.code(404).send({ error: NO_GRAPH })

    const { coChangeAccuracy: accuracy, scannedAt } = graph.metadata
    const files = Object.values(graph.nodes)
      .filter((node) => node.type === 'file')
      .map((node) => ({
        file: node.filePath,
        commits: node.modificationCount ?? 0,
        partners: trustedPartners(graph.coChange?.[node.filePath] ?? [], accuracy).filter((p) =>
          fs.existsSync(path.join(rootDir, p.file))
        ).length,
      }))
      .sort(
        (a, b) => b.partners - a.partners || b.commits - a.commits || a.file.localeCompare(b.file)
      )

    return {
      project: path.basename(path.resolve(rootDir)),
      scannedAt,
      accuracy: accuracy
        ? {
            ...accuracy,
            hits: Math.round(accuracy.precision * accuracy.predictions),
            rated: isMeasured(accuracy),
          }
        : null,
      files,
    }
  })

  app.get('/api/brief/*', async (request, reply) => {
    const file = path.posix.normalize((request.params as { '*': string })['*'])
    if (file === '..' || file.startsWith('../') || path.isAbsolute(file) || file.includes('\0')) {
      return reply.code(400).send({ error: 'Invalid file path' })
    }

    const graph = await loadGraph(rootDir)
    if (!graph) return reply.code(404).send({ error: NO_GRAPH })

    // Only files the scan recorded can be read
    if (graph.nodes[file]?.type !== 'file') {
      return reply.code(404).send({ error: 'This file is not in the scan' })
    }

    const brief = buildFileBrief(graph, rootDir, file)
    return {
      file: brief.file,
      parsed: brief.parsed,
      partners: trustedPartners(brief.coChange, brief.coChangeAccuracy).sort(
        (a, b) => b.confidence - a.confidence || b.shared - a.shared
      ),
      dependents: brief.dependents.length,
      complexity: brief.maxComplexity,
      complexSymbol: brief.complexSymbol ?? null,
      commits: brief.churn,
      hotspotPercentile: brief.hotspotPercentile,
      tests: brief.tests,
      agentText: renderAgentBrief(brief),
    }
  })
}
