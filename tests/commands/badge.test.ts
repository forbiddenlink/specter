import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { KnowledgeGraph } from '../../src/graph/types.js'

vi.mock('../../src/auto-scan.js', () => ({
  ensureGraph: vi.fn(),
}))

vi.mock('../../src/analyzers/complexity.js', () => ({
  generateComplexityReport: vi.fn(),
}))

import { generateComplexityReport } from '../../src/analyzers/complexity.js'
import { ensureGraph } from '../../src/auto-scan.js'

describe('badge command', () => {
  let tmp: string
  let logSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    vi.clearAllMocks()
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'specter-badge-'))
    logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.mocked(ensureGraph).mockResolvedValue({} as KnowledgeGraph)
    vi.mocked(generateComplexityReport).mockReturnValue({
      averageComplexity: 3.6,
      maxComplexity: 10,
      totalComplexity: 10,
      hotspots: [],
      distribution: { low: 1, medium: 0, high: 0, veryHigh: 0 },
    })
  })

  afterEach(() => {
    fs.rmSync(tmp, { recursive: true, force: true })
    logSpy.mockRestore()
  })

  async function run(args: string[]) {
    const { register } = await import('../../src/commands/analysis/badge.js')
    const { Command } = await import('commander')
    const program = new Command()
    register(program)
    await program.parseAsync(['node', 'test', 'badge', ...args])
  }

  it('writes an svg and prints a markdown snippet', async () => {
    const out = path.join(tmp, 'b.svg')
    await run(['-d', tmp, '--out', out])
    const svg = fs.readFileSync(out, 'utf8')
    expect(svg).toContain('health 82')
    const printed = logSpy.mock.calls.map((c) => String(c[0])).join('\n')
    expect(printed).toContain('npmjs.com/package/@purplegumdropz/specter')
  })

  it('writes endpoint json when --endpoint is given', async () => {
    const out = path.join(tmp, 'b.svg')
    const ep = path.join(tmp, 'ep.json')
    await run(['-d', tmp, '--out', out, '--endpoint', ep])
    expect(JSON.parse(fs.readFileSync(ep, 'utf8'))).toEqual({
      schemaVersion: 1,
      label: 'specter',
      message: 'health 82',
      color: 'brightgreen',
    })
  })

  it('writes nothing when no graph is available', async () => {
    vi.mocked(ensureGraph).mockResolvedValue(null)
    const out = path.join(tmp, 'b.svg')
    await run(['-d', tmp, '--out', out])
    expect(fs.existsSync(out)).toBe(false)
  })
})
