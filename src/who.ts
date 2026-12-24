/**
 * Who - Expert Finder
 *
 * Identifies who knows the most about a specific file or area
 * based on git history and contribution patterns.
 */

import { type SimpleGit, simpleGit } from 'simple-git'
import { type GitPerson, mergeIdentities } from './analyzers/git-history.js'
import type { KnowledgeGraph } from './graph/types.js'

export interface Expert {
  name: string
  email: string
  commits: number
  linesChanged: number
  lastTouch: string
  expertise: 'primary' | 'significant' | 'contributor'
  recentActivity: boolean
}

export interface WhoResult {
  filePath: string
  exists: boolean
  experts: Expert[]
  relatedExperts: Array<{
    file: string
    expert: string
    reason: string
  }>
  suggestions: string[]
}

interface AuthorStats {
  name: string
  email: string
  commits: number
  linesChanged: number
  lastTouch: string
}

const AUTHOR_FORMAT = '%x1e%aN%x1f%aE%x1f%aI'

/**
 * Commits and changed lines per person for one file
 */
async function getAuthorStats(
  git: SimpleGit,
  filePath: string,
  personFor: (name: string, email: string) => GitPerson
): Promise<AuthorStats[]> {
  const raw = await git.raw([
    'log',
    '--numstat',
    `--format=${AUTHOR_FORMAT}`,
    '--max-count=100',
    '--',
    filePath,
  ])
  const authors = new Map<string, AuthorStats>()

  // Newest first, so the first commit seen for a person is their latest
  for (const record of raw.split('\x1e')) {
    const [header = '', ...changes] = record.split('\n')
    const [name, email, date] = header.split('\x1f')
    if (!date) continue

    const person = personFor(name ?? '', email ?? '')
    const key = person.email || person.name
    let stats = authors.get(key)
    if (!stats) {
      stats = { ...person, commits: 0, linesChanged: 0, lastTouch: date }
      authors.set(key, stats)
    }
    stats.commits++
    for (const change of changes) {
      const match = change.match(/^(\d+)\t(\d+)\t/)
      if (match) stats.linesChanged += Number(match[1]) + Number(match[2])
    }
  }

  return [...authors.values()]
}

/**
 * Everyone who has committed to the repo, with one entry per person
 */
async function getRepoPeople(
  git: SimpleGit
): Promise<{ personFor: (name: string, email: string) => GitPerson; count: number }> {
  const raw = await git.raw(['log', '--format=%aN%x1f%aE'])
  const people = raw
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [name = '', email = ''] = line.split('\x1f')
      return { name, email }
    })
  const personFor = mergeIdentities(people)
  const count = new Set(
    people.map((p) => {
      const person = personFor(p.name, p.email)
      return person.email || person.name
    })
  ).size
  return { personFor, count }
}

/**
 * Build expert list from author stats
 */
function buildExpertList(authorStats: AuthorStats[]): Expert[] {
  const totalCommits = authorStats.reduce((sum, s) => sum + s.commits, 0)
  const experts: Expert[] = []
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)

  for (const stats of authorStats) {
    const commitPercentage = stats.commits / totalCommits
    const recentActivity = new Date(stats.lastTouch) > thirtyDaysAgo

    let expertise: Expert['expertise']
    if (commitPercentage >= 0.5) {
      expertise = 'primary'
    } else if (commitPercentage >= 0.2) {
      expertise = 'significant'
    } else {
      expertise = 'contributor'
    }

    experts.push({
      ...stats,
      expertise,
      recentActivity,
    })
  }

  // Sort by expertise level, then commits
  experts.sort((a, b) => {
    const order = { primary: 0, significant: 1, contributor: 2 }
    if (order[a.expertise] !== order[b.expertise]) {
      return order[a.expertise] - order[b.expertise]
    }
    return b.commits - a.commits
  })

  return experts
}

/**
 * Find experts for related files
 */
async function findRelatedExperts(
  git: SimpleGit,
  graph: KnowledgeGraph,
  filePath: string,
  primaryExperts: Expert[],
  personFor: (name: string, email: string) => GitPerson
): Promise<Array<{ file: string; expert: string; reason: string }>> {
  const relatedExperts: Array<{ file: string; expert: string; reason: string }> = []

  // Find related files from graph edges
  const relatedFiles: string[] = []
  for (const edge of graph.edges) {
    if (edge.type === 'imports') {
      const sourceNode = graph.nodes[edge.source]
      const targetNode = graph.nodes[edge.target]

      if (sourceNode?.filePath === filePath && targetNode) {
        relatedFiles.push(targetNode.filePath)
      } else if (targetNode?.filePath === filePath && sourceNode) {
        relatedFiles.push(sourceNode.filePath)
      }
    }
  }

  // Get top expert for each related file (limit to 3)
  for (const relatedFile of relatedFiles.slice(0, 3)) {
    try {
      const relatedLog = await git.log({ file: relatedFile, maxCount: 20 })

      if (relatedLog.total > 0) {
        // Find most frequent author
        const authorCounts = new Map<string, number>()
        for (const commit of relatedLog.all) {
          const { name } = personFor(commit.author_name, commit.author_email)
          authorCounts.set(name, (authorCounts.get(name) || 0) + 1)
        }

        const topAuthor = [...authorCounts.entries()].sort((a, b) => b[1] - a[1])[0]
        if (topAuthor && !primaryExperts.find((e) => e.name === topAuthor[0])) {
          relatedExperts.push({
            file: relatedFile,
            expert: topAuthor[0],
            reason: `Expert on related file (${topAuthor[1]} commits)`,
          })
        }
      }
    } catch {
      // Skip this related file
    }
  }

  return relatedExperts
}

/**
 * Generate suggestions based on expert analysis
 */
function generateSuggestions(experts: Expert[], repoPeople: number): string[] {
  const suggestions: string[] = []

  if (experts.length === 0) {
    suggestions.push('No contributors found for this file.')
    return suggestions
  }

  if (repoPeople === 1) {
    suggestions.push('One person made every commit in this repository.')
    return suggestions
  }

  const primary = experts.find((e) => e.expertise === 'primary')
  if (primary) {
    suggestions.push(`${primary.name} is the primary expert - start with them.`)
  }

  const recentExperts = experts.filter((e) => e.recentActivity)
  const mostRecentExpert = recentExperts[0]
  if (mostRecentExpert && mostRecentExpert !== primary) {
    suggestions.push(`${mostRecentExpert.name} has been active recently.`)
  }

  if (experts.length === 1) {
    suggestions.push('Only one person has changed this file.')
  }

  if (experts.every((e) => !e.recentActivity)) {
    suggestions.push('Nobody has changed this file in the last 30 days.')
  }

  return suggestions
}

/**
 * Find experts for a file - refactored from monolithic function
 */
export async function findExperts(
  rootDir: string,
  filePath: string,
  graph: KnowledgeGraph
): Promise<WhoResult> {
  const git: SimpleGit = simpleGit(rootDir)

  // Check if git repo
  try {
    await git.status()
  } catch {
    return {
      filePath,
      exists: false,
      experts: [],
      relatedExperts: [],
      suggestions: ['This is not a git repository.'],
    }
  }

  // Check if file exists in graph
  const fileNode = Object.values(graph.nodes).find(
    (n) => n.type === 'file' && (n.filePath === filePath || n.filePath.endsWith(filePath))
  )

  const actualPath = fileNode?.filePath || filePath

  try {
    const { personFor, count: repoPeople } = await getRepoPeople(git)

    // Get author statistics
    const authorStats = await getAuthorStats(git, actualPath, personFor)

    if (authorStats.length === 0) {
      return {
        filePath: actualPath,
        exists: false,
        experts: [],
        relatedExperts: [],
        suggestions: [`No git history found for ${actualPath}`],
      }
    }

    // Build expert list
    const experts = buildExpertList(authorStats)

    // Find related experts
    const relatedExperts = await findRelatedExperts(git, graph, actualPath, experts, personFor)

    // Generate suggestions
    const suggestions = generateSuggestions(experts, repoPeople)

    return {
      filePath: actualPath,
      exists: true,
      experts: experts.slice(0, 5),
      relatedExperts: relatedExperts.slice(0, 3),
      suggestions,
    }
  } catch (error) {
    return {
      filePath: actualPath,
      exists: false,
      experts: [],
      relatedExperts: [],
      suggestions: [`Error analyzing file: ${error instanceof Error ? error.message : 'Unknown'}`],
    }
  }
}

/**
 * Format who result for display
 */
export function formatWho(result: WhoResult): string {
  const lines: string[] = []

  lines.push('┏━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┓')
  lines.push('┃  👤 WHO KNOWS THIS CODE?                         ┃')
  lines.push('┗━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┛')
  lines.push('')
  lines.push(`File: ${result.filePath}`)
  lines.push('')

  if (!result.exists || result.experts.length === 0) {
    lines.push('No experts found for this file.')
    if (result.suggestions.length > 0) {
      lines.push('')
      for (const suggestion of result.suggestions) {
        lines.push(`  ${suggestion}`)
      }
    }
    return lines.join('\n')
  }

  lines.push('EXPERTS')
  lines.push('─'.repeat(50))

  for (let i = 0; i < result.experts.length; i++) {
    const expert = result.experts[i]
    if (!expert) continue
    const rank = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : '  '
    const badge =
      expert.expertise === 'primary'
        ? '⭐ Primary'
        : expert.expertise === 'significant'
          ? '📌 Significant'
          : '👤 Contributor'

    const lastTouchDate = new Date(expert.lastTouch).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })

    lines.push(`${rank} ${expert.name}`)
    lines.push(`   ${badge} | ${expert.commits} commits | ${expert.linesChanged} lines changed`)
    lines.push(`   Last touch: ${lastTouchDate}${expert.recentActivity ? ' (recent)' : ''}`)
    lines.push('')
  }

  if (result.relatedExperts.length > 0) {
    lines.push('RELATED EXPERTS')
    lines.push('─'.repeat(50))
    for (const related of result.relatedExperts) {
      lines.push(`  ${related.expert}`)
      lines.push(`    ${related.reason}`)
      lines.push(`    File: ${related.file}`)
      lines.push('')
    }
  }

  if (result.suggestions.length > 0) {
    lines.push('SUGGESTIONS')
    lines.push('─'.repeat(50))
    for (const suggestion of result.suggestions) {
      lines.push(`  💡 ${suggestion}`)
    }
    lines.push('')
  }

  lines.push('━'.repeat(51))

  return lines.join('\n')
}
