import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createGitClient } from '../../src/analyzers/git.js'
import { mineCommits } from '../../src/analyzers/git-history.js'
import { ensureGraph } from '../../src/auto-scan.js'
import { analyzeCoupling } from '../../src/coupling.js'
import { buildKnowledgeGraph, updateGraphIncremental } from '../../src/graph/builder.js'
import { getChangedFiles } from '../../src/graph/changes.js'
import { hasMeasuredCode, isUnparsedSource } from '../../src/graph/languages.js'
import { isGraphStale, loadGraph, saveGraph } from '../../src/graph/persistence.js'
import { loadSnapshots } from '../../src/history/storage.js'
import { runCoChangeBacktest } from '../../src/risk/backtest.js'
import { buildFileBrief, renderAgentBrief } from '../../src/risk/brief.js'
import * as getCodebaseSummary from '../../src/tools/get-codebase-summary.js'

let dir: string

function git(...args: string[]): void {
  execFileSync('git', args, {
    cwd: dir,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
    },
  })
}

function write(file: string, content: string): void {
  const full = path.join(dir, file)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, content)
}

const scan = async () =>
  (await buildKnowledgeGraph({ rootDir: dir, includeGitHistory: true })).graph

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'specter-lang-'))
  git('init', '-q')
  write('.gitignore', 'ignored/\n')
  write('ignored/skip.py', 'x = 1\n')
  write('venv/lib/dep.py', 'x = 1\n')
  write('tests/test_client.py', 'def test(): pass\n')
  for (let i = 0; i < 8; i++) {
    write('app/client.py', `import models\nn = ${i}\n`)
    write('app/models.py', `n = ${i}\n`)
    git('add', '-A')
    git('commit', '-q', '-m', `change ${i}`)
  }
})

afterEach(() => {
  process.exitCode = undefined
  vi.restoreAllMocks()
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('languages without a parser', () => {
  it('adds file nodes with git history, and leaves out ignored files, dependencies and tests', async () => {
    const graph = await scan()
    const files = Object.values(graph.nodes).map((n) => n.id)
    expect(files.sort()).toEqual(['app/client.py', 'app/models.py'])
    expect(graph.metadata.languages).toEqual({ python: 2 })
    expect(graph.nodes['app/client.py']).toMatchObject({ language: 'python', modificationCount: 8 })
    expect(graph.nodes['app/client.py']?.complexity).toBeUndefined()
  })

  it('names co-change partners without claiming there is no import', async () => {
    const graph = await scan()
    const brief = buildFileBrief(graph, dir, 'app/client.py')
    expect(brief.parsed).toBe(false)
    expect(brief.coChange).toEqual([
      expect.objectContaining({ file: 'app/models.py', linked: null }),
    ])
    expect(brief.tests).toEqual(['tests/test_client.py'])
    expect(renderAgentBrief(brief) ?? '').not.toContain('no import link')

    const { pairs } = await analyzeCoupling(dir, graph)
    expect(pairs[0]?.suggestion).toBe('Imports are not read in this language')
    expect(pairs[0]?.type).toBe('unknown')
  })

  it('counts these files in the backtest', async () => {
    const commits = await mineCommits(createGitClient(dir))
    const rows = runCoChangeBacktest(commits, {
      settings: [{ minShared: 3, minConfidence: 0.5 }],
    })
    expect(rows[0]?.hits).toBeGreaterThan(0)
  })

  it('never gives unmeasured code a health score', async () => {
    const graph = await scan()
    expect(hasMeasuredCode(graph)).toBe(false)
    await saveGraph(graph, dir)
    expect(await loadSnapshots(dir)).toEqual([])
    expect(getCodebaseSummary.execute(graph, {}).summary).toContain('not measured')

    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await ensureGraph(dir, { measured: true })).toBeNull()
    expect(error.mock.calls.flat().join(' ')).toContain('Not measured')
    expect(await ensureGraph(dir)).not.toBeNull()
  })

  it('updates to the same graph as a full scan', async () => {
    const before = await scan()
    write('app/models.py', 'n = 99\nm = 1\n')
    write('app/new.go', 'package app\n')
    fs.rmSync(path.join(dir, 'app/client.py'))
    const changed = await getChangedFiles(dir, before)
    // More than 40% of a tiny repository changed, so ask for the update directly
    const files = changed ?? ['app/models.py', 'app/new.go', 'app/client.py']
    const updated = (await updateGraphIncremental(before, files, { rootDir: dir })).graph
    const full = await scan()
    expect(updated.nodes).toEqual(full.nodes)
    expect(updated.metadata.languages).toEqual({ python: 1, go: 1 })
  })

  it('is not stale right after a scan', async () => {
    await saveGraph(await scan(), dir)
    expect(await isGraphStale(dir)).toBe(false)
  })

  it('scans again when another version wrote the graph', async () => {
    const graph = await scan()
    await saveGraph({ ...graph, version: '1.0.0' }, dir)
    const fresh = await ensureGraph(dir, { quiet: true })
    expect(fresh?.version).toBe(graph.version)
    expect((await loadGraph(dir))?.version).toBe(graph.version)
  })
})

describe('isUnparsedSource', () => {
  it.each([
    ['src/a.py', true],
    ['cmd/main.go', true],
    ['cmd/main_test.go', false],
    ['spec/user_spec.rb', false],
    ['src/UserTest.java', false],
    ['vendor/x/y.go', false],
    ['api/v1_pb2.py', false],
    ['src/a.ts', false],
    ['README.md', false],
  ])('%s: %s', (file, expected) => {
    expect(isUnparsedSource(file)).toBe(expected)
  })
})
