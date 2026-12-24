/**
 * DORA Metrics - DevOps Research & Assessment
 *
 * Industry-standard metrics for measuring software delivery performance:
 * 1. Deployment Frequency - How often code is deployed
 * 2. Lead Time for Changes - Time from commit to deploy
 * 3. Change Failure Rate - % of deployments causing failures
 * 4. Mean Time to Recovery - Time to recover from failures
 */

import { type LogResult, type SimpleGit, simpleGit } from 'simple-git'
import {
  aggregateMetrics,
  analyzeChangeFailures,
  calculateLeadTimes,
  calculateMTTR,
  getDeployments,
} from './dora-helpers.js'

// Types
export type PerformanceLevel = 'elite' | 'high' | 'medium' | 'low'

export interface DoraMetric {
  /** null when git has nothing to measure it from */
  value: number | null
  level: PerformanceLevel | null
  description: string
}

export interface DoraMetrics {
  deploymentFrequency: DoraMetric
  leadTimeForChanges: DoraMetric
  changeFailureRate: DoraMetric
  meanTimeToRecovery: DoraMetric
  /** null when the period has no version tags, which stand in for deploys */
  overallLevel: PerformanceLevel | null
  period: { start: Date; end: Date }
  rawData: {
    deployCount: number
    commitCount: number
    revertCount: number
    mergeCount: number
    weeksAnalyzed: number
  }
}

/** Custom log entry format used in DORA metrics calculation */
interface DoraLogEntry {
  hash: string
  date: string
  message: string
  refs: string
}

// DORA benchmarks based on research
const BENCHMARKS = {
  deploymentFrequency: {
    elite: 7, // Multiple per day = 7+ per week
    high: 1, // Weekly
    medium: 0.25, // Monthly (1/4 per week)
    // Low = less than monthly
  },
  leadTimeForChanges: {
    elite: 1, // < 1 hour
    high: 24 * 7, // < 1 week (in hours)
    medium: 24 * 30, // < 1 month (in hours)
    // Low = > 1 month
  },
  changeFailureRate: {
    elite: 5, // < 5%
    high: 10, // < 10%
    medium: 15, // < 15%
    // Low = > 15%
  },
  meanTimeToRecovery: {
    elite: 1, // < 1 hour
    high: 24, // < 1 day (in hours)
    medium: 24 * 7, // < 1 week (in hours)
    // Low = > 1 week
  },
}

/**
 * Determine performance level for deployment frequency
 */
function getDeployFrequencyLevel(deploysPerWeek: number): PerformanceLevel {
  if (deploysPerWeek >= BENCHMARKS.deploymentFrequency.elite) return 'elite'
  if (deploysPerWeek >= BENCHMARKS.deploymentFrequency.high) return 'high'
  if (deploysPerWeek >= BENCHMARKS.deploymentFrequency.medium) return 'medium'
  return 'low'
}

/**
 * Determine performance level for lead time
 */
function getLeadTimeLevel(hours: number): PerformanceLevel {
  if (hours <= BENCHMARKS.leadTimeForChanges.elite) return 'elite'
  if (hours <= BENCHMARKS.leadTimeForChanges.high) return 'high'
  if (hours <= BENCHMARKS.leadTimeForChanges.medium) return 'medium'
  return 'low'
}

/**
 * Determine performance level for change failure rate
 */
function getFailureRateLevel(percentage: number): PerformanceLevel {
  if (percentage <= BENCHMARKS.changeFailureRate.elite) return 'elite'
  if (percentage <= BENCHMARKS.changeFailureRate.high) return 'high'
  if (percentage <= BENCHMARKS.changeFailureRate.medium) return 'medium'
  return 'low'
}

/**
 * Determine performance level for MTTR
 */
function getMTTRLevel(hours: number): PerformanceLevel {
  if (hours <= BENCHMARKS.meanTimeToRecovery.elite) return 'elite'
  if (hours <= BENCHMARKS.meanTimeToRecovery.high) return 'high'
  if (hours <= BENCHMARKS.meanTimeToRecovery.medium) return 'medium'
  return 'low'
}

/**
 * Get human-readable description for deployment frequency
 */
function getDeployFrequencyDescription(deploysPerWeek: number): string {
  if (deploysPerWeek >= 7) return 'Multiple per day'
  if (deploysPerWeek >= 5) return 'Daily'
  if (deploysPerWeek >= 1) return 'Weekly'
  if (deploysPerWeek >= 0.25) return 'Monthly'
  if (deploysPerWeek > 0) return 'Quarterly'
  return 'No deployments'
}

/**
 * Get human-readable description for lead time
 */
function getLeadTimeDescription(hours: number): string {
  if (hours < 1) return '< 1 hour'
  if (hours < 24) return `${Math.round(hours)} hours`
  const days = hours / 24
  if (days < 7) return `${days.toFixed(1)} days`
  const weeks = days / 7
  if (weeks < 4) return `${weeks.toFixed(1)} weeks`
  const months = days / 30
  return `${months.toFixed(1)} months`
}

/**
 * Get human-readable description for failure rate
 */
function getFailureRateDescription(percentage: number): string {
  if (percentage === 0) return 'No failures detected'
  if (percentage < 5) return `${percentage.toFixed(1)}% (Excellent)`
  if (percentage < 10) return `${percentage.toFixed(1)}% (Good)`
  if (percentage < 15) return `${percentage.toFixed(1)}% (Moderate)`
  return `${percentage.toFixed(1)}% (Needs improvement)`
}

/**
 * Get human-readable description for MTTR
 */
function getMTTRDescription(hours: number): string {
  if (hours < 1) return '< 1 hour'
  if (hours < 24) return `${hours.toFixed(1)} hours`
  const days = hours / 24
  if (days < 7) return `${days.toFixed(1)} days`
  return `${(days / 7).toFixed(1)} weeks`
}

/**
 * Calculate overall performance level from individual metrics
 */
function calculateOverallLevel(metrics: {
  deploymentFrequency: DoraMetric
  leadTimeForChanges: DoraMetric
  changeFailureRate: DoraMetric
  meanTimeToRecovery: DoraMetric
}): PerformanceLevel | null {
  const levels = [
    metrics.deploymentFrequency.level,
    metrics.leadTimeForChanges.level,
    metrics.changeFailureRate.level,
    metrics.meanTimeToRecovery.level,
  ].filter((level) => level !== null)
  if (metrics.deploymentFrequency.level === null || levels.length === 0) return null

  const levelScores: Record<PerformanceLevel, number> = {
    elite: 4,
    high: 3,
    medium: 2,
    low: 1,
  }

  const avgScore = levels.reduce((sum, level) => sum + levelScores[level], 0) / levels.length

  if (avgScore >= 3.5) return 'elite'
  if (avgScore >= 2.5) return 'high'
  if (avgScore >= 1.5) return 'medium'
  return 'low'
}

/**
 * Parse time period string (e.g., "6 months ago")
 */
function parsePeriod(since: string): Date {
  const sinceDate = new Date()
  const match = since.match(/(\d+)\s*(month|week|day|year)s?\s*ago/i)

  if (match?.[1] && match[2]) {
    const amount = parseInt(match[1], 10)
    const unit = match[2].toLowerCase()
    switch (unit) {
      case 'day':
        sinceDate.setDate(sinceDate.getDate() - amount)
        break
      case 'week':
        sinceDate.setDate(sinceDate.getDate() - amount * 7)
        break
      case 'month':
        sinceDate.setMonth(sinceDate.getMonth() - amount)
        break
      case 'year':
        sinceDate.setFullYear(sinceDate.getFullYear() - amount)
        break
    }
  }

  return sinceDate
}

/**
 * Calculate DORA metrics from git history
 */
export async function calculateDora(
  rootDir: string,
  options: { since?: string } = {}
): Promise<DoraMetrics> {
  const git: SimpleGit = simpleGit(rootDir)
  const since = options.since || '6 months ago'
  const startDate = parsePeriod(since)
  const endDate = new Date()

  // Calculate weeks in analysis period
  const msPerWeek = 7 * 24 * 60 * 60 * 1000
  const weeksAnalyzed = Math.max(1, (endDate.getTime() - startDate.getTime()) / msPerWeek)

  try {
    // Fetch git data using helper functions
    const deployments = await getDeployments(git, startDate, endDate)

    const tags = await git.tags()
    const leadTimes = await calculateLeadTimes(git, tags, since, startDate, endDate)

    const log: LogResult<DoraLogEntry> = await git.log({
      '--since': since,
      format: {
        hash: '%H',
        date: '%aI',
        message: '%s',
        refs: '%D',
      },
    })

    const changeFailures = analyzeChangeFailures([...log.all])
    const recoveryTimes = calculateMTTR([...log.all])

    // Aggregate metrics
    const metrics = aggregateMetrics({
      deployCount: deployments.count,
      weeksAnalyzed,
      leadTimes,
      commitCount: log.all.length,
      revertCount: changeFailures.reverts,
      mergeCount: changeFailures.merges,
      recoveryTimes,
    })

    const measured = (
      value: number | null,
      levelOf: (v: number) => PerformanceLevel,
      describe: (v: number) => string,
      missing: string
    ): DoraMetric =>
      value === null
        ? { value: null, level: null, description: missing }
        : {
            value: Math.round(value * 100) / 100,
            level: levelOf(value),
            description: describe(value),
          }

    // Build metrics with levels and descriptions
    const deploymentFrequency = measured(
      metrics.deploysPerWeek,
      getDeployFrequencyLevel,
      getDeployFrequencyDescription,
      'No version tags in this period'
    )
    const leadTimeForChanges = measured(
      metrics.avgLeadTime,
      getLeadTimeLevel,
      getLeadTimeDescription,
      'Needs version tags'
    )
    const changeFailureRate = measured(
      metrics.failureRate,
      getFailureRateLevel,
      getFailureRateDescription,
      'Needs version tags'
    )
    const meanTimeToRecovery = measured(
      metrics.avgMTTR,
      getMTTRLevel,
      getMTTRDescription,
      'No revert followed by a fix found'
    )

    return {
      deploymentFrequency,
      leadTimeForChanges,
      changeFailureRate,
      meanTimeToRecovery,
      overallLevel: calculateOverallLevel({
        deploymentFrequency,
        leadTimeForChanges,
        changeFailureRate,
        meanTimeToRecovery,
      }),
      period: { start: startDate, end: endDate },
      rawData: {
        deployCount: deployments.count,
        commitCount: log.all.length,
        revertCount: changeFailures.reverts,
        mergeCount: changeFailures.merges,
        weeksAnalyzed: Math.round(weeksAnalyzed * 10) / 10,
      },
    }
  } catch (_error) {
    const missing: DoraMetric = { value: null, level: null, description: 'No git history' }
    return {
      deploymentFrequency: missing,
      leadTimeForChanges: missing,
      changeFailureRate: missing,
      meanTimeToRecovery: missing,
      overallLevel: null,
      period: { start: startDate, end: endDate },
      rawData: {
        deployCount: 0,
        commitCount: 0,
        revertCount: 0,
        mergeCount: 0,
        weeksAnalyzed: 0,
      },
    }
  }
}

/**
 * Format DORA metrics for display
 */
export function formatDora(metrics: DoraMetrics): string {
  const { rawData } = metrics
  const lines: string[] = ['DORA metrics', '']

  if (metrics.overallLevel === null) {
    lines.push(
      'Not enough data. Specter counts git version tags as deploys, and this period has none.'
    )
    lines.push('Tag your releases, or use --since to cover a longer period.')
  } else {
    lines.push(`Overall Performance: ${metrics.overallLevel.toUpperCase()}`)
    lines.push('')
    const rows: Array<[string, DoraMetric, string, string]> = [
      ['Deployment frequency', metrics.deploymentFrequency, '/week', 'several a day'],
      ['Lead time for changes', metrics.leadTimeForChanges, '', 'under 1 hour'],
      ['Change failure rate', metrics.changeFailureRate, '%', 'under 5%'],
      ['Time to recovery', metrics.meanTimeToRecovery, '', 'under 1 hour'],
    ]
    for (const [label, metric, unit, target] of rows) {
      const value = unit && metric.value !== null ? `${metric.value}${unit}` : metric.description
      const level = metric.level ?? 'no data'
      lines.push(`  ${label.padEnd(23)}${value.padEnd(36)}${level.padEnd(9)}elite: ${target}`)
    }
    lines.push('')
    lines.push('Version tags count as deploys and revert commits count as failures.')
  }

  lines.push('')
  lines.push(
    `${rawData.commitCount} commits, ${rawData.deployCount} tags and ${rawData.revertCount} reverts in ${rawData.weeksAnalyzed} weeks.`
  )
  lines.push('')
  return lines.join('\n')
}
