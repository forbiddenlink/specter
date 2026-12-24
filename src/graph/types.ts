/**
 * Knowledge Graph Types
 *
 * Defines the structure of the codebase knowledge graph.
 */

export type NodeType = 'file' | 'function' | 'class' | 'interface' | 'type' | 'variable' | 'enum'

export type EdgeType =
  | 'imports'
  | 'exports'
  | 'calls'
  | 'extends'
  | 'implements'
  | 'uses'
  | 'contains'

export interface GraphNode {
  id: string
  type: NodeType
  name: string
  filePath: string
  lineStart: number
  lineEnd: number
  exported: boolean
  complexity?: number
  lastModified?: string
  modificationCount?: number
  contributors?: string[]
  documentation?: string
}

export interface GraphEdge {
  id: string
  source: string
  target: string
  type: EdgeType
  weight?: number
  metadata?: Record<string, unknown>
}

export interface FileNode extends GraphNode {
  type: 'file'
  /** 'typescript' | 'tsx' | 'javascript' | 'jsx' are parsed; see graph/languages.ts for the rest */
  language: string
  lineCount: number
  importCount: number
  exportCount: number
}

export interface FunctionNode extends GraphNode {
  type: 'function'
  parameters: string[]
  returnType?: string
  isAsync: boolean
  isGenerator: boolean
}

export interface ClassNode extends GraphNode {
  type: 'class'
  isAbstract: boolean
  extends?: string
  implements?: string[]
  memberCount: number
}

export interface GraphMetadata {
  scannedAt: string
  scanDurationMs: number
  rootDir: string
  fileCount: number
  totalLines: number
  languages: Record<string, number>
  nodeCount: number
  edgeCount: number
  /** HEAD when the graph was built; incremental scans diff from here */
  headCommit?: string
  /** Distinct authors in the mined history window (1 = solo project) */
  authorCount?: number
  /** Uncommitted/untracked files at scan time; rechecked next scan in case they were reverted */
  dirtyFiles?: string[]
  /**
   * Backtested co-change hit rate on this repo. When minShared/minConfidence are
   * set, the scan calibrated them to this repo and the brief uses them; otherwise
   * the numbers describe the brief's default thresholds.
   */
  coChangeAccuracy?: {
    precision: number
    predictions: number
    /** Share of edits where any pair was strong enough to predict (0-1) */
    coverage?: number
    /** Commits replayed */
    commits?: number
    minShared?: number
    minConfidence?: number
  }
}

/** A file that historically changes in the same commits as another file */
export interface CoChangePartner {
  file: string
  /** Commits that touched both files */
  shared: number
  /** shared / total (0-1) */
  confidence: number
  /** Commits that touched the target file, leaving out bulk commits. Absent in older graphs. */
  total?: number
}

/** Raise this when a scan measures files differently, so older graphs get a full rescan */
export const GRAPH_VERSION = '1.1.0'

export interface KnowledgeGraph {
  version: string
  metadata: GraphMetadata
  nodes: Record<string, GraphNode>
  edges: GraphEdge[]
  /** Change coupling per file path (absent on graphs built before 1.3) */
  coChange?: Record<string, CoChangePartner[]>
  /** Files with a relative import that resolved to nothing; re-analyzed when files are added */
  unresolvedImporters?: string[]
}

export interface ComplexityHotspot {
  filePath: string
  name: string
  type: NodeType
  complexity: number
  lineStart: number
  lineEnd: number
}

export interface FileRelationship {
  filePath: string
  imports: Array<{
    source: string
    symbols: string[]
    isDefault: boolean
  }>
  importedBy: Array<{
    filePath: string
    symbols: string[]
  }>
  exports: Array<{
    name: string
    type: NodeType
    isDefault: boolean
  }>
}

export interface CodebaseStats {
  files: number
  lines: number
  functions: number
  classes: number
  interfaces: number
  types: number
  enums: number
  avgComplexity: number
  maxComplexity: number
  hotspotCount: number
  deadCodeCount: number
}

export interface GitFileHistory {
  filePath: string
  lastModified: string
  commitCount: number
  contributorCount: number
  contributors: Array<{
    name: string
    email: string
    commits: number
    lastCommit: string
  }>
  recentCommits: Array<{
    hash: string
    message: string
    author: string
    date: string
  }>
}

export interface ChangeCoupling {
  file1: string
  file2: string
  couplingStrength: number // 0-1, percentage of times they change together
  sharedCommits: number
  totalCommitsFile1: number
  totalCommitsFile2: number
  /** Undefined when Specter does not read imports in one of the two languages */
  hasImportRelationship?: boolean
  recentExamples: Array<{
    hash: string
    message: string
    date: string
  }>
}

export interface ChangeCouplingResult {
  targetFile: string
  coupledFiles: ChangeCoupling[]
  insights: string[]
}

export interface KnowledgeRisk {
  path: string
  type: 'file' | 'directory'
  busFactor: number // Number of people who understand this (1 = critical)
  primaryOwner: string
  ownershipPercentage: number
  totalContributors: number
  lastTouchedBy: string
  daysSinceLastChange: number
  riskLevel: 'critical' | 'high' | 'medium' | 'low'
}

export interface BusFactorAnalysis {
  /** null when git history could not be read, which is not the same as a low score */
  overallBusFactor: number | null
  /** People who changed the analyzed files in the history window */
  contributorCount: number
  criticalAreas: KnowledgeRisk[]
  ownershipDistribution: Array<{
    contributor: string
    filesOwned: number
    percentage: number
  }>
  insights: string[]
}
