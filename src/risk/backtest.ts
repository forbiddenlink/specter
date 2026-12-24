/**
 * Co-change backtest
 *
 * Replays history oldest to newest. At each evaluated commit, every source file in
 * it acts as "the file being edited"; the co-change model built only from earlier
 * commits predicts its partners, and the commit's other files are the truth. This
 * is the evaluation design of Zimmermann et al., "Mining Version Histories to
 * Guide Software Changes" (ROSE, TSE 2005).
 *
 * The result answers: when the brief names a partner, how often was it right
 * (precision), how many real partners did it name (recall), and how often did it
 * say anything at all (coverage).
 */

import type { MinedCommit } from '../analyzers/git-history.js'
import { isUnparsedSource } from '../graph/languages.js'

export interface ThresholdSetting {
  minShared: number
  minConfidence: number
}

export interface BacktestRow extends ThresholdSetting {
  /** Edited-file queries evaluated */
  queries: number
  /** Queries where at least one partner was predicted */
  answered: number
  predictions: number
  hits: number
  /** Actual partner files across all queries */
  actual: number
  precision: number
  recall: number
  coverage: number
}

export interface BacktestOptions {
  /** Most recent commits evaluated (older ones only train) */
  evalCommits?: number
  /** Drop this many of the newest usable commits first, to evaluate an older window */
  skipNewest?: number
  maxFilesPerCommit?: number
  /** Partners shown per file, as in the brief */
  topK?: number
  settings?: ThresholdSetting[]
  /** Which paths count as source files */
  isSource?: (file: string) => boolean
}

export const DEFAULT_BACKTEST_SETTINGS: ThresholdSetting[] = [
  { minShared: 2, minConfidence: 0.3 },
  { minShared: 3, minConfidence: 0.3 },
  { minShared: 3, minConfidence: 0.5 },
  { minShared: 5, minConfidence: 0.3 },
  { minShared: 5, minConfidence: 0.5 },
  { minShared: 8, minConfidence: 0.6 },
]

/**
 * Settings a scan may choose from. The floor matches what computeCoChange stores
 * (>= 3 shared commits, >= 30% confidence), so any chosen setting can be applied.
 */
export const CALIBRATION_SETTINGS: ThresholdSetting[] = [3, 4, 5, 8].flatMap((minShared) =>
  [0.3, 0.4, 0.5, 0.6, 0.7].map((minConfidence) => ({ minShared, minConfidence }))
)

export interface CalibrationOptions {
  /** Lowest acceptable precision for the chosen setting */
  minPrecision?: number
  /** Predictions a row needs before its precision is trusted */
  minPredictions?: number
  /**
   * The setting used without calibration. When its own precision is trusted, it
   * becomes the floor, so calibration can widen coverage but never lose precision.
   */
  baseline?: ThresholdSetting
}

/**
 * Pick the setting that speaks most often while staying accurate: the highest
 * coverage among rows at or above the precision floor, ties broken by precision.
 * The floor is `minPrecision`, raised to the baseline's precision when the
 * baseline has enough predictions. Returns undefined when no row qualifies.
 *
 * The winner's precision is optimistic on the rows it was picked from. Report the
 * rate from other commits instead: see calibrateCoChange.
 */
export function pickCalibratedSetting(
  rows: BacktestRow[],
  options: CalibrationOptions = {}
): BacktestRow | undefined {
  const { minPrecision = 0.4, minPredictions = 20, baseline } = options
  const base = baseline
    ? rows.find(
        (r) => r.minShared === baseline.minShared && r.minConfidence === baseline.minConfidence
      )
    : undefined
  const floor =
    base && base.predictions >= minPredictions
      ? Math.max(minPrecision, base.precision)
      : minPrecision
  return rows
    .filter((r) => r.predictions >= minPredictions && r.precision >= floor)
    .sort((a, b) => b.coverage - a.coverage || b.precision - a.precision)[0]
}

export interface CoChangeCalibration {
  /** The setting the brief uses in this repo */
  setting: ThresholdSetting
  /** False when no setting qualified and `setting` is the default */
  calibrated: boolean
  /** Every setting scored on the newest commits */
  rows: BacktestRow[]
  /** `setting` scored on the newest commits, which played no part in choosing it */
  heldOut: BacktestRow
}

/**
 * Choose a setting on older commits, then score it on the newest ones. The two windows
 * do not overlap, so the reported precision is not inflated by the choice.
 */
export function calibrateCoChange(
  commitsNewestFirst: MinedCommit[],
  baseline: ThresholdSetting,
  options: Pick<BacktestOptions, 'evalCommits'> = {}
): CoChangeCalibration | undefined {
  const usable = usableCommits(commitsNewestFirst).length
  const evalCommits = Math.min(options.evalCommits ?? 300, Math.floor(usable / 2))
  if (evalCommits < 1) return undefined

  const window = { evalCommits, settings: CALIBRATION_SETTINGS }
  const older = runCoChangeBacktest(commitsNewestFirst, { ...window, skipNewest: evalCommits })
  const rows = runCoChangeBacktest(commitsNewestFirst, window)
  const picked = pickCalibratedSetting(older, { baseline })
  const { minShared, minConfidence } = picked ?? baseline
  const heldOut = rows.find((r) => r.minShared === minShared && r.minConfidence === minConfidence)
  if (!heldOut) return undefined
  return { setting: { minShared, minConfidence }, calibrated: picked !== undefined, rows, heldOut }
}

const SOURCE = /\.(m|c)?(t|j)sx?$/
const NOT_SOURCE = /(^|\/)(node_modules|dist|build|\.next)\/|\.d\.ts$|\.(test|spec)\./

const isSourceFile = (f: string): boolean =>
  (SOURCE.test(f) && !NOT_SOURCE.test(f)) || isUnparsedSource(f)

/** Source files per commit, oldest first, without empty and bulk commits */
function usableCommits(
  commitsNewestFirst: MinedCommit[],
  isSource: (file: string) => boolean = isSourceFile,
  maxFilesPerCommit = 30
): string[][] {
  return [...commitsNewestFirst]
    .reverse()
    .map((c) => [...new Set(c.files.filter(isSource))])
    .filter((files) => files.length > 0 && files.length <= maxFilesPerCommit)
}

export function runCoChangeBacktest(
  commitsNewestFirst: MinedCommit[],
  options: BacktestOptions = {}
): BacktestRow[] {
  const {
    evalCommits = 300,
    skipNewest = 0,
    maxFilesPerCommit,
    topK = 3,
    settings = DEFAULT_BACKTEST_SETTINGS,
    isSource,
  } = options

  const usable = usableCommits(commitsNewestFirst, isSource, maxFilesPerCommit)
  const chronological = usable.slice(0, Math.max(0, usable.length - skipNewest))
  const evalStart = Math.max(0, chronological.length - evalCommits)
  const commitCount = new Map<string, number>()
  const pairCount = new Map<string, Map<string, number>>()
  const rows = settings.map((s) => ({
    ...s,
    queries: 0,
    answered: 0,
    predictions: 0,
    hits: 0,
    actual: 0,
  }))

  chronological.forEach((files, index) => {
    // Single-file commits count too: a partner predicted for a file edited alone was wrong
    if (index >= evalStart) {
      for (const file of files) {
        const total = commitCount.get(file) ?? 0
        const partners = pairCount.get(file)
        const actual = new Set(files.filter((f) => f !== file))

        for (const row of rows) {
          row.queries++
          row.actual += actual.size
          if (!partners || total === 0) continue

          const predicted = [...partners]
            .filter(([, shared]) => shared >= row.minShared && shared / total >= row.minConfidence)
            .sort((a, b) => b[1] - a[1])
            .slice(0, topK)
            .map(([f]) => f)

          if (predicted.length === 0) continue
          row.answered++
          row.predictions += predicted.length
          row.hits += predicted.filter((f) => actual.has(f)).length
        }
      }
    }

    // Learn from this commit only after predicting it
    for (const file of files) commitCount.set(file, (commitCount.get(file) ?? 0) + 1)
    for (let i = 0; i < files.length; i++) {
      for (let j = i + 1; j < files.length; j++) {
        bump(pairCount, files[i] as string, files[j] as string)
        bump(pairCount, files[j] as string, files[i] as string)
      }
    }
  })

  return rows.map((r) => ({
    ...r,
    precision: r.predictions > 0 ? r.hits / r.predictions : 0,
    recall: r.actual > 0 ? r.hits / r.actual : 0,
    coverage: r.queries > 0 ? r.answered / r.queries : 0,
  }))
}

function bump(map: Map<string, Map<string, number>>, a: string, b: string): void {
  let inner = map.get(a)
  if (!inner) {
    inner = new Map()
    map.set(a, inner)
  }
  inner.set(b, (inner.get(b) ?? 0) + 1)
}
