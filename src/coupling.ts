/**
 * Coupling Analysis - Hidden Dependency Discovery
 *
 * Finds files that always change together but aren't directly connected.
 * This reveals hidden coupling - a sign of poor architecture or missing abstractions.
 */

import path from 'node:path'
import { type SimpleGit, simpleGit } from 'simple-git'
import { mineCommits } from './analyzers/git-history.js'
import { isParsed, isSourceFile } from './graph/languages.js'
import type { KnowledgeGraph } from './graph/types.js'

/** 'unknown': the files are in a language whose imports are not read */
type CouplingType = 'hidden' | 'expected' | 'suspicious' | 'unknown'

export interface CoupledPair {
  file1: string
  file2: string
  coChangeCount: number // Times changed together
  totalChanges: number // Total changes to either file
  couplingStrength: number // 0-100
  hasDirectDependency: boolean // Are they imports?
  type: CouplingType
  suggestion: string
}

export interface CouplingResult {
  pairs: CoupledPair[]
  hiddenCouplings: number // Count of hidden dependencies
  expectedCouplings: number
  suspiciousCouplings: number
  unknownCouplings: number
  recommendations: string[]
}

interface FileChangeData {
  commitHashes: Set<string>
  totalChanges: number
}

/**
 * Build a map of which commits touched which files
 */
async function buildCoChangeMatrix(
  git: SimpleGit,
  maxCommits: number = 500
): Promise<Map<string, FileChangeData>> {
  const fileChanges = new Map<string, FileChangeData>()

  for (const commit of await mineCommits(git, { maxCommits })) {
    const files = commit.files.filter((f) => isSourceFile(f))
    // Skip huge commits (likely bulk operations)
    if (files.length > 20) continue

    for (const file of files) {
      const existing = fileChanges.get(file)
      if (existing) {
        existing.commitHashes.add(commit.hash)
        existing.totalChanges++
      } else {
        fileChanges.set(file, { commitHashes: new Set([commit.hash]), totalChanges: 1 })
      }
    }
  }

  return fileChanges
}

/** Two shared commits happen by chance; the change-risk brief uses the same minimum */
const MIN_SHARED_COMMITS = 3

/**
 * A source file and its own test, such as src/a/foo.ts and tests/a/foo.test.ts
 */
export function isTestPair(file1: string, file2: string): boolean {
  const stem = (f: string) =>
    path
      .basename(f)
      .replace(/\.(ts|tsx|js|jsx)$/, '')
      .replace(/\.(test|spec)$/, '')
  const isTest = (f: string) => /\.(test|spec)\.(ts|tsx|js|jsx)$/.test(f)
  return isTest(file1) !== isTest(file2) && stem(file1) === stem(file2)
}

/**
 * Build import relationships from the knowledge graph
 */
function buildImportSet(graph: KnowledgeGraph): Set<string> {
  const importEdges = new Set<string>()

  for (const edge of graph.edges) {
    if (edge.type === 'imports') {
      // Extract file paths from node IDs
      const sourceNode = graph.nodes[edge.source]
      const targetNode = graph.nodes[edge.target]

      if (sourceNode && targetNode) {
        const sourceFile = sourceNode.filePath
        const targetFile = targetNode.filePath

        if (sourceFile && targetFile) {
          // Store both directions for easy lookup
          importEdges.add(`${sourceFile}:${targetFile}`)
          importEdges.add(`${targetFile}:${sourceFile}`)
        }
      }
    }
  }

  return importEdges
}

/**
 * Check if two files are in unrelated paths
 */
function arePathsUnrelated(file1: string, file2: string): boolean {
  const parts1 = file1.split('/')
  const parts2 = file2.split('/')

  // Same directory = related
  if (parts1.length > 1 && parts2.length > 1) {
    if (parts1[0] === parts2[0]) {
      // Same top-level directory
      if (parts1.length > 2 && parts2.length > 2) {
        // Check second level too
        return parts1[1] !== parts2[1]
      }
      return false
    }
  }

  // Different top-level directories = potentially unrelated
  return true
}

/**
 * Determine coupling type
 */
function determineCouplingType(
  strength: number,
  hasImport: boolean,
  pathsUnrelated: boolean,
  testPair: boolean,
  importsRead: boolean
): CouplingType {
  if (hasImport || testPair) {
    return 'expected'
  }

  if (strength >= 70 && pathsUnrelated) {
    return 'suspicious'
  }

  if (!importsRead) {
    return 'unknown'
  }

  if (strength >= 50) {
    return 'hidden'
  }

  return 'expected'
}

/**
 * Generate suggestion based on coupling type
 */
function generateSuggestion(
  type: CouplingType,
  strength: number,
  hasImport: boolean,
  testPair: boolean,
  importsRead: boolean
): string {
  switch (type) {
    case 'suspicious':
      return `These files are in different areas and change together ${strength}% of the time. Check both when you edit one.`
    case 'hidden':
      return `No import links these files, so the compiler will not warn you. Check both when you edit one.`
    case 'expected':
      if (testPair) return 'A file and its test'
      return hasImport ? 'Linked by an import' : 'Weak link: no import between them'
    case 'unknown':
      return 'Imports are not read in this language'
  }
}

/**
 * Analyze coupling between all files in the codebase
 */
export async function analyzeCoupling(
  rootDir: string,
  graph: KnowledgeGraph,
  options: { minStrength?: number; hiddenOnly?: boolean } = {}
): Promise<CouplingResult> {
  const { minStrength = 30, hiddenOnly = false } = options
  const git: SimpleGit = simpleGit(rootDir)

  // Check if git repo
  try {
    await git.status()
  } catch {
    return {
      pairs: [],
      hiddenCouplings: 0,
      expectedCouplings: 0,
      suspiciousCouplings: 0,
      unknownCouplings: 0,
      recommendations: ['This is not a git repository.'],
    }
  }

  // Build co-change matrix
  const fileChanges = await buildCoChangeMatrix(git)

  // Build import set from graph
  const importSet = buildImportSet(graph)

  // Calculate coupling between all file pairs
  const pairs: CoupledPair[] = []
  const files = [...fileChanges.keys()]
  const processedPairs = new Set<string>()

  for (let i = 0; i < files.length; i++) {
    const file1 = files[i]
    if (!file1) continue
    const data1 = fileChanges.get(file1)
    if (!data1) continue

    for (let j = i + 1; j < files.length; j++) {
      const file2 = files[j]
      if (!file2) continue
      const data2 = fileChanges.get(file2)
      if (!data2) continue

      // Skip already processed
      const pairKey = [file1, file2].sort().join(':')
      if (processedPairs.has(pairKey)) continue
      processedPairs.add(pairKey)

      // Count shared commits
      let coChangeCount = 0
      for (const hash of data1.commitHashes) {
        if (data2.commitHashes.has(hash)) {
          coChangeCount++
        }
      }

      if (coChangeCount < MIN_SHARED_COMMITS) continue

      // Calculate coupling strength (Jaccard-like coefficient)
      const totalChanges = data1.totalChanges + data2.totalChanges - coChangeCount
      const couplingStrength = Math.round(
        (coChangeCount / Math.min(data1.totalChanges, data2.totalChanges)) * 100
      )

      if (couplingStrength < minStrength) continue

      // Check for import relationship
      const hasDirectDependency =
        importSet.has(`${file1}:${file2}`) || importSet.has(`${file2}:${file1}`)

      const importsRead = isParsed(file1) && isParsed(file2)

      // Check if paths are unrelated
      const pathsUnrelated = arePathsUnrelated(file1 as string, file2 as string)

      // Determine coupling type
      const type = determineCouplingType(
        couplingStrength,
        hasDirectDependency,
        pathsUnrelated,
        isTestPair(file1 as string, file2 as string),
        importsRead
      )

      // Filter if hiddenOnly
      if (hiddenOnly && (type === 'expected' || type === 'unknown')) continue

      const suggestion = generateSuggestion(
        type,
        couplingStrength,
        hasDirectDependency,
        isTestPair(file1 as string, file2 as string),
        importsRead
      )

      pairs.push({
        file1: file1 as string,
        file2: file2 as string,
        coChangeCount,
        totalChanges,
        couplingStrength,
        hasDirectDependency,
        type,
        suggestion,
      })
    }
  }

  // Sort by coupling strength (descending), then by type priority
  const typePriority = { suspicious: 0, hidden: 1, unknown: 2, expected: 3 }
  pairs.sort((a, b) => {
    const typeDiff = typePriority[a.type] - typePriority[b.type]
    if (typeDiff !== 0) return typeDiff
    return b.couplingStrength - a.couplingStrength
  })

  // Count by type
  const hiddenCouplings = pairs.filter((p) => p.type === 'hidden').length
  const expectedCouplings = pairs.filter((p) => p.type === 'expected').length
  const suspiciousCouplings = pairs.filter((p) => p.type === 'suspicious').length

  const unknownCouplings = pairs.filter((p) => p.type === 'unknown').length

  // Generate recommendations
  const recommendations = generateRecommendations(
    pairs,
    hiddenCouplings,
    suspiciousCouplings,
    unknownCouplings
  )

  return {
    pairs,
    hiddenCouplings,
    expectedCouplings,
    suspiciousCouplings,
    unknownCouplings,
    recommendations,
  }
}

/**
 * Generate recommendations based on coupling analysis
 */
function generateRecommendations(
  pairs: CoupledPair[],
  hiddenCount: number,
  suspiciousCount: number,
  unknownCount: number
): string[] {
  const recommendations: string[] = []

  if (suspiciousCount > 0) {
    recommendations.push(
      `Found ${suspiciousCount} suspicious coupling(s) between unrelated areas - these may indicate architectural issues`
    )
  }

  if (hiddenCount > 5) {
    recommendations.push(
      `${hiddenCount} hidden dependencies found - consider a refactoring sprint to extract shared abstractions`
    )
  } else if (hiddenCount > 0) {
    recommendations.push(
      `${hiddenCount} hidden dependency pair(s) found - review if explicit imports or shared modules are needed`
    )
  }

  // Find files that appear in multiple hidden couplings
  const fileAppearances = new Map<string, number>()
  for (const pair of pairs.filter((p) => p.type === 'hidden' || p.type === 'suspicious')) {
    fileAppearances.set(pair.file1, (fileAppearances.get(pair.file1) || 0) + 1)
    fileAppearances.set(pair.file2, (fileAppearances.get(pair.file2) || 0) + 1)
  }

  const hotFiles = [...fileAppearances.entries()]
    .filter(([_, count]) => count >= 3)
    .sort((a, b) => b[1] - a[1])

  if (hotFiles.length > 0) {
    const topFile = hotFiles[0]
    if (topFile) {
      recommendations.push(
        `"${topFile[0]}" appears in ${topFile[1]} hidden couplings - consider refactoring this file into a shared module`
      )
    }
  }

  if (hiddenCount === 0 && suspiciousCount === 0 && unknownCount === 0) {
    recommendations.push('No hidden couplings detected in the last 500 commits.')
  }

  return recommendations
}

/**
 * Format coupling results for CLI output
 */
export function formatCoupling(result: CouplingResult): string {
  const lines: string[] = []

  // Header
  lines.push(`\u250F${'\u2501'.repeat(53)}\u2513`)
  lines.push('\u2503  \uD83D\uDD17 COUPLING ANALYSIS                               \u2503')
  lines.push(`\u2517${'\u2501'.repeat(53)}\u251B`)
  lines.push('')

  // Summary
  const total =
    result.hiddenCouplings +
    result.expectedCouplings +
    result.suspiciousCouplings +
    result.unknownCouplings
  lines.push(`${total} pair${total === 1 ? '' : 's'} of files change together:`)
  lines.push(`  \uD83D\uDD34 Suspicious (unrelated paths): ${result.suspiciousCouplings}`)
  lines.push(`  \uD83D\uDFE1 Hidden (no import):           ${result.hiddenCouplings}`)
  lines.push(`  \uD83D\uDFE2 Expected (import or own test): ${result.expectedCouplings}`)
  if (result.unknownCouplings > 0) {
    lines.push(`  Imports not read (language):  ${result.unknownCouplings}`)
  }
  lines.push('')

  // Hidden and suspicious couplings
  const problemPairs = result.pairs.filter((p) => p.type === 'hidden' || p.type === 'suspicious')

  if (problemPairs.length > 0) {
    lines.push('NO IMPORT LINK')
    lines.push('\u2500'.repeat(53))
    lines.push('The compiler will not warn you about these. Check both when you edit one.')
    lines.push('')

    for (const pair of problemPairs.slice(0, 15)) {
      lines.push(`${pair.file1} \u2194 ${pair.file2}`)
      lines.push(
        `   ${pair.coChangeCount} shared commits, ${pair.couplingStrength}% of the less-changed file's commits`
      )
      lines.push('')
    }

    if (problemPairs.length > 15) {
      lines.push(`... and ${problemPairs.length - 15} more hidden couplings`)
      lines.push('')
    }
  }

  // The rest, briefly
  const sections: Array<[string, CoupledPair[]]> = [
    ['CHANGE TOGETHER, IMPORTS NOT READ', result.pairs.filter((p) => p.type === 'unknown')],
    ['EXPECTED COUPLINGS', result.pairs.filter((p) => p.type === 'expected')],
  ]
  for (const [title, pairs] of sections) {
    if (pairs.length === 0) continue
    lines.push(title)
    lines.push('\u2500'.repeat(53))
    lines.push('')

    for (const pair of pairs.slice(0, 5)) {
      lines.push(`   ${pair.file1} \u2194 ${pair.file2}`)
      lines.push(
        `      ${pair.couplingStrength}% correlation (${pair.coChangeCount} shared commits)`
      )
    }

    if (pairs.length > 5) {
      lines.push(`   ... and ${pairs.length - 5} more`)
    }
    lines.push('')
  }

  // Recommendations
  if (result.recommendations.length > 0) {
    lines.push('RECOMMENDATIONS')
    lines.push('\u2500'.repeat(53))
    lines.push('')

    for (const rec of result.recommendations) {
      lines.push(`  \u2022 ${rec}`)
    }
    lines.push('')
  }

  return lines.join('\n')
}
