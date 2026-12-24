/**
 * Numbers read from git must match the history. Runs against real temporary repositories.
 *
 * @vitest-environment node
 */

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { simpleGit } from 'simple-git'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { worstFunction } from '../src/analyzers/complexity.js'
import { mergeIdentities, mineCommits } from '../src/analyzers/git-history.js'
import { analyzeKnowledgeDistribution } from '../src/analyzers/knowledge.js'
import { analyzeBusFactor, formatBusFactor } from '../src/bus-factor.js'
import { isTestPair } from '../src/coupling.js'
import { buildKnowledgeGraph } from '../src/graph/builder.js'
import { codebaseHealthScore } from '../src/health-score.js'
import { createSnapshot } from '../src/history/snapshot.js'
import { loadSnapshots, saveSnapshot } from '../src/history/storage.js'
import { findExperts } from '../src/who.js'
import { explainWhy } from '../src/why.js'

vi.setConfig({ testTimeout: 30_000 })

let dir: string

function git(args: string[], name = 'Ann', email = 'ann@example.com'): void {
  execFileSync('git', args, {
    cwd: dir,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: name,
      GIT_AUTHOR_EMAIL: email,
      GIT_COMMITTER_NAME: name,
      GIT_COMMITTER_EMAIL: email,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
    },
  })
}

function commit(file: string, content: string, message: string, name?: string, email?: string) {
  const full = path.join(dir, file)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, content)
  git(['add', '-A'])
  git(['commit', '-q', '-m', message], name, email)
}

const code = (n: number) => `export function a(x: number) {\n  return x > ${n} ? 1 : 2\n}\n`

beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'specter-true-')))
})

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('mergeIdentities', () => {
  it('counts one person once across names and emails', () => {
    const who = mergeIdentities([
      { name: 'Ann Lee', email: 'ann@work.com' },
      { name: 'Ann Lee', email: 'ann@home.com' },
      { name: 'annlee', email: 'ann@home.com' },
      { name: 'Bob', email: 'bob@work.com' },
    ])
    expect(who('annlee', 'ann@home.com')).toEqual(who('Ann Lee', 'ann@work.com'))
    expect(who('Bob', 'bob@work.com').name).toBe('Bob')
  })
})

describe('one person with two identities', () => {
  beforeEach(() => {
    git(['init', '-q'])
    commit('src/a.ts', code(1), 'feat: first version', 'Ann Lee', 'ann@work.com')
    commit('src/a.ts', code(2), 'fix: second version', 'Ann Lee', 'ann@home.com')
    commit('src/a.ts', code(3), 'fix: third version', 'annlee', 'ann@home.com')
  })

  it('has a bus factor of 1 everywhere', async () => {
    const knowledge = await analyzeKnowledgeDistribution(dir, ['src/a.ts'])
    expect(knowledge.contributorCount).toBe(1)
    expect(knowledge.overallBusFactor).toBe(1)

    const { graph } = await buildKnowledgeGraph({ rootDir: dir })
    const report = await analyzeBusFactor(graph)
    expect(report.contributorCount).toBe(1)
    expect(formatBusFactor(report)).toContain('One person made every commit')
  })

  it('names one expert with every commit', async () => {
    const { graph } = await buildKnowledgeGraph({ rootDir: dir })
    const result = await findExperts(dir, 'src/a.ts', graph)
    expect(result.experts).toHaveLength(1)
    expect(result.experts[0]?.commits).toBe(3)
  })

  it('reports the first commit as the origin', async () => {
    const { graph } = await buildKnowledgeGraph({ rootDir: dir })
    const result = await explainWhy(dir, 'src/a.ts', graph)
    expect(JSON.stringify(result)).toContain('feat: first version')
  })
})

describe('two people', () => {
  it('has a bus factor above 1 when both share the file', async () => {
    git(['init', '-q'])
    commit('src/a.ts', code(1), 'one', 'Ann', 'ann@x.com')
    commit('src/a.ts', code(2), 'two', 'Bob', 'bob@x.com')
    const knowledge = await analyzeKnowledgeDistribution(dir, ['src/a.ts'])
    expect(knowledge.contributorCount).toBe(2)
    expect(knowledge.overallBusFactor).toBeGreaterThan(1)
  })
})

describe('no git history', () => {
  it('reports an unknown bus factor, not a number', async () => {
    fs.mkdirSync(path.join(dir, 'src'))
    fs.writeFileSync(path.join(dir, 'src/a.ts'), code(1))
    expect((await analyzeKnowledgeDistribution(dir, ['src/a.ts'])).overallBusFactor).toBeNull()

    const { graph } = await buildKnowledgeGraph({ rootDir: dir })
    const report = await analyzeBusFactor(graph)
    expect(report.overallBusFactor).toBeNull()
    expect(formatBusFactor(report)).toContain('Bus factor: unknown')
  })
})

describe('mineCommits', () => {
  it('uses paths relative to a scanned subdirectory', async () => {
    git(['init', '-q'])
    commit('packages/app/src/a.ts', code(1), 'app')
    commit('other/b.ts', code(1), 'other')
    const commits = await mineCommits(simpleGit(path.join(dir, 'packages/app')))
    expect(commits.flatMap((c) => c.files)).toEqual(['src/a.ts'])
  })
})

describe('health score', () => {
  it('is the same in a stored snapshot, even one saved with an old score', async () => {
    git(['init', '-q'])
    commit('src/a.ts', code(1), 'one')
    const { graph } = await buildKnowledgeGraph({ rootDir: dir })
    const snapshot = await createSnapshot(graph)
    expect(snapshot.metrics.healthScore).toBe(codebaseHealthScore(graph))

    snapshot.metrics.healthScore = 0
    await saveSnapshot(dir, snapshot)
    const [loaded] = await loadSnapshots(dir)
    expect(loaded?.metrics.healthScore).toBe(codebaseHealthScore(graph))
  })

  it('leaves out snapshots from a version that measured differently', async () => {
    git(['init', '-q'])
    commit('src/a.ts', code(1), 'one')
    const { graph } = await buildKnowledgeGraph({ rootDir: dir })
    await saveSnapshot(dir, await createSnapshot({ ...graph, version: '1.0.0' }))
    expect(await loadSnapshots(dir)).toEqual([])
  })
})

describe('isTestPair', () => {
  it('matches a source file with its own test only', () => {
    expect(isTestPair('src/a/foo.ts', 'tests/a/foo.test.ts')).toBe(true)
    expect(isTestPair('src/a/foo.ts', 'tests/a/bar.test.ts')).toBe(false)
    expect(isTestPair('src/a/foo.ts', 'src/b/foo.ts')).toBe(false)
  })
})

describe('complexity', () => {
  it('counts a class method once and names the worst function', async () => {
    fs.mkdirSync(path.join(dir, 'src'))
    fs.writeFileSync(
      path.join(dir, 'src/a.ts'),
      `export class Box {
  open(x: number) {
    if (x > 1) return 1
    if (x > 2) return 2
    return 3
  }
}
export function plain() {
  return 1
}
`
    )
    const { graph } = await buildKnowledgeGraph({ rootDir: dir })
    // Box itself 1, Box.open 3, plain 1
    expect(graph.nodes['src/a.ts']?.complexity).toBe(5)
    expect(worstFunction(graph, 'src/a.ts')).toEqual({ complexity: 3, name: 'Box.open' })
  })
})
