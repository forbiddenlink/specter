/**
 * Dashboard API against a saved graph and the real static files.
 *
 * @vitest-environment node
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Fastify, { type FastifyInstance } from 'fastify'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { registerApiRoutes } from '../../src/dashboard/api.js'
import { saveGraph } from '../../src/graph/persistence.js'
import type { GraphNode, KnowledgeGraph } from '../../src/graph/types.js'

let root: string
let app: FastifyInstance

function file(filePath: string): GraphNode {
  return {
    id: filePath,
    type: 'file',
    name: path.basename(filePath),
    filePath,
    lineStart: 1,
    lineEnd: 10,
    exported: true,
    modificationCount: 10,
    contributors: ['Ann'],
  }
}

function graph(precision: number): KnowledgeGraph {
  const files = ['src/a.ts', 'src/b.ts', 'src/quiet.ts'].map(file)
  return {
    version: '1.0.0',
    metadata: {
      scannedAt: '2026-10-03T00:00:00Z',
      scanDurationMs: 1,
      rootDir: root,
      fileCount: 3,
      totalLines: 30,
      languages: {},
      nodeCount: 3,
      edgeCount: 0,
      authorCount: 1,
      coChangeAccuracy: {
        precision,
        predictions: 40,
        coverage: 0.05,
        commits: 200,
        minShared: 3,
        minConfidence: 0.4,
      },
    },
    nodes: Object.fromEntries(files.map((n) => [n.id, n])),
    edges: [],
    coChange: {
      'src/a.ts': [
        { file: 'src/b.ts', shared: 6, confidence: 0.6 },
        { file: 'src/quiet.ts', shared: 1, confidence: 0.1 },
        { file: 'src/deleted.ts', shared: 9, confidence: 0.9 },
      ],
    },
  }
}

const get = (url: string) => app.inject({ method: 'GET', url })

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'specter-dash-'))
  fs.mkdirSync(path.join(root, 'src'))
  for (const name of ['a', 'b', 'quiet']) fs.writeFileSync(path.join(root, `src/${name}.ts`), '')
  app = Fastify()
  registerApiRoutes(app, root)
})

afterEach(async () => {
  await app.close()
  fs.rmSync(root, { recursive: true, force: true })
})

describe('without a scan', () => {
  it('says which command to run', async () => {
    const response = await get('/api/files')
    expect(response.statusCode).toBe(404)
    expect(response.json().error).toContain('specter scan')
  })
})

describe('GET /api/files', () => {
  it('puts files with partners first and counts only existing, trusted partners', async () => {
    await saveGraph(graph(0.5), root)
    const body = (await get('/api/files')).json()
    expect(body.files[0]).toEqual({ file: 'src/a.ts', commits: 10, partners: 1 })
    expect(body.files).toHaveLength(3)
    expect(body.accuracy).toMatchObject({ hits: 20, predictions: 40, rated: true })
  })

  it('counts no partners when predictions do not hold in this repo', async () => {
    await saveGraph(graph(0.1), root)
    const body = (await get('/api/files')).json()
    expect(body.files.every((f: { partners: number }) => f.partners === 0)).toBe(true)
  })
})

describe('GET /api/brief/*', () => {
  beforeEach(() => saveGraph(graph(0.5), root))

  it('returns the same partners the agent reads', async () => {
    const body = (await get('/api/brief/src/a.ts')).json()
    expect(body.partners).toEqual([{ file: 'src/b.ts', shared: 6, confidence: 0.6, linked: false }])
    expect(body.agentText).toContain('src/b.ts')
    expect(body.agentText).not.toContain('src/quiet.ts')
  })

  it('has no agent text for a file with nothing to warn about', async () => {
    expect((await get('/api/brief/src/quiet.ts')).json().agentText).toBeNull()
  })

  it('refuses paths outside the project', async () => {
    for (const bad of ['..%2F..%2Fetc%2Fpasswd', '%2Fetc%2Fpasswd', 'src%2F..%2F..%2Fx']) {
      expect((await get(`/api/brief/${bad}`)).statusCode).toBe(400)
    }
  })

  it('refuses files that are not in the scan', async () => {
    expect((await get('/api/brief/package.json')).statusCode).toBe(404)
  })
})
