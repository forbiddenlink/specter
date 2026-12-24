import { describe, expect, it } from 'vitest'
import type { MinedCommit } from '../../src/analyzers/git-history.js'
import {
  type BacktestRow,
  calibrateCoChange,
  pickCalibratedSetting,
  runCoChangeBacktest,
} from '../../src/risk/backtest.js'

const c = (i: number, files: string[]): MinedCommit => ({
  hash: `h${i}`,
  author: 'a',
  email: 'a@x.com',
  date: '2026-01-01T00:00:00Z',
  subject: '',
  files,
})

/** Newest first, as git log returns */
const newestFirst = (commits: MinedCommit[]) => [...commits].reverse()

describe('runCoChangeBacktest', () => {
  it('scores a perfectly coupled pair as fully precise', () => {
    const history = Array.from({ length: 10 }, (_, i) => c(i, ['a.ts', 'b.ts']))
    const [row] = runCoChangeBacktest(newestFirst(history), {
      evalCommits: 4,
      settings: [{ minShared: 3, minConfidence: 0.5 }],
    })
    expect(row).toMatchObject({
      queries: 8,
      answered: 8,
      hits: 8,
      precision: 1,
      recall: 1,
      coverage: 1,
    })
  })

  it('never uses the evaluated commit to predict itself', () => {
    // Only one commit pairs a and b: there is no earlier evidence for it
    const [row] = runCoChangeBacktest([c(0, ['a.ts', 'b.ts'])], {
      evalCommits: 1,
      settings: [{ minShared: 1, minConfidence: 0 }],
    })
    expect(row?.answered).toBe(0)
  })

  it('counts a wrong prediction against precision', () => {
    const history = [
      ...Array.from({ length: 5 }, (_, i) => c(i, ['a.ts', 'b.ts'])),
      c(5, ['a.ts', 'c.ts']),
    ]
    const [row] = runCoChangeBacktest(newestFirst(history), {
      evalCommits: 1,
      settings: [{ minShared: 3, minConfidence: 0.5 }],
    })
    // Editing a.ts predicts b.ts, but c.ts changed
    expect(row?.hits).toBe(0)
    expect(row?.precision).toBe(0)
  })

  it('counts a prediction for a file edited alone as a miss', () => {
    const history = [...Array.from({ length: 5 }, (_, i) => c(i, ['a.ts', 'b.ts'])), c(5, ['a.ts'])]
    const [row] = runCoChangeBacktest(newestFirst(history), {
      evalCommits: 1,
      settings: [{ minShared: 3, minConfidence: 0.5 }],
    })
    expect(row).toMatchObject({ queries: 1, answered: 1, hits: 0, precision: 0 })
  })

  it('never predicts test files', () => {
    const history = Array.from({ length: 6 }, (_, i) => c(i, ['a.ts', 'a.test.ts']))
    const [row] = runCoChangeBacktest(newestFirst(history), {
      evalCommits: 6,
      settings: [{ minShared: 1, minConfidence: 0 }],
    })
    expect(row?.predictions).toBe(0)
  })
})

describe('pickCalibratedSetting', () => {
  const row = (
    minShared: number,
    minConfidence: number,
    precision: number,
    coverage: number,
    predictions = 50
  ): BacktestRow => ({
    minShared,
    minConfidence,
    precision,
    coverage,
    predictions,
    queries: 100,
    answered: Math.round(coverage * 100),
    hits: Math.round(precision * predictions),
    actual: 100,
    recall: 0,
  })

  it('picks the widest-coverage setting that stays precise enough', () => {
    const picked = pickCalibratedSetting([
      row(5, 0.5, 0.6, 0.05),
      row(3, 0.4, 0.45, 0.2),
      row(3, 0.3, 0.3, 0.4),
    ])
    expect(picked).toMatchObject({ minShared: 3, minConfidence: 0.4 })
  })

  it('breaks coverage ties by precision', () => {
    const picked = pickCalibratedSetting([row(3, 0.4, 0.42, 0.2), row(4, 0.4, 0.5, 0.2)])
    expect(picked).toMatchObject({ minShared: 4 })
  })

  it('never trades away precision the baseline already has', () => {
    const rows = [row(5, 0.5, 0.51, 0.15), row(4, 0.4, 0.43, 0.29)]
    const baseline = { minShared: 5, minConfidence: 0.5 }
    expect(pickCalibratedSetting(rows, { baseline })).toMatchObject({ minShared: 5 })
    // A baseline with too few predictions sets no floor
    const thin = [row(5, 0.5, 0.9, 0.01, 6), row(3, 0.4, 0.44, 0.05)]
    expect(pickCalibratedSetting(thin, { baseline })).toMatchObject({ minShared: 3 })
  })

  it('ignores rows with too few predictions to trust', () => {
    expect(pickCalibratedSetting([row(3, 0.3, 0.9, 0.5, 5)])).toBeUndefined()
  })

  it('returns undefined when no setting reaches the precision floor', () => {
    expect(pickCalibratedSetting([row(3, 0.3, 0.2, 0.4), row(5, 0.5, 0.35, 0.1)])).toBeUndefined()
  })
})

describe('calibrateCoChange', () => {
  const baseline = { minShared: 5, minConfidence: 0.5 }

  it('reports the rate from newer commits, not from the ones that chose the setting', () => {
    // a and b always change together in the older half, never in the newer half
    const history = Array.from({ length: 80 }, (_, i) => c(i, i < 40 ? ['a.ts', 'b.ts'] : ['a.ts']))
    const result = calibrateCoChange(newestFirst(history), baseline)
    expect(result?.calibrated).toBe(true)
    expect(result?.heldOut.predictions).toBeGreaterThanOrEqual(20)
    expect(result?.heldOut.hits).toBe(0)
  })

  it('falls back to the default setting when none qualifies, and handles no history', () => {
    const history = Array.from({ length: 10 }, (_, i) => c(i, ['a.ts']))
    expect(calibrateCoChange(newestFirst(history), baseline)).toMatchObject({
      calibrated: false,
      setting: baseline,
    })
    expect(calibrateCoChange([], baseline)).toBeUndefined()
  })
})
