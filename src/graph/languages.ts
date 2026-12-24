/**
 * Which files count as source, and how much Specter can read in each.
 *
 * TypeScript and JavaScript are parsed, so they have complexity, symbols and imports.
 * Other languages have file nodes only: their git history is real, but a missing import
 * or complexity means "not read", never "none".
 */

import fs from 'node:fs'
import path from 'node:path'
import fg from 'fast-glob'
import { simpleGit } from 'simple-git'
import type { FileNode, KnowledgeGraph } from './types.js'

const UNPARSED_LANGUAGES: Record<string, string> = {
  py: 'python',
  go: 'go',
  rs: 'rust',
  rb: 'ruby',
  java: 'java',
  kt: 'kotlin',
  scala: 'scala',
  swift: 'swift',
  php: 'php',
  cs: 'csharp',
  c: 'c',
  h: 'c',
  cc: 'cpp',
  cpp: 'cpp',
  hpp: 'cpp',
  m: 'objective-c',
  dart: 'dart',
  ex: 'elixir',
  exs: 'elixir',
  lua: 'lua',
  vue: 'vue',
  svelte: 'svelte',
  astro: 'astro',
}

const PARSED = /\.(ts|tsx|js|jsx)$/
const UNPARSED = new RegExp(`\\.(${Object.keys(UNPARSED_LANGUAGES).join('|')})$`)

/** Tests by file name, and generated code. TypeScript tests are left out the same way */
const UNPARSED_SKIP =
  /(^|\/)(test_[^/]*|[^/]*_test|[^/]*_spec|[^/]*Tests?|conftest)\.\w+$|_pb2(_grpc)?\.py$|\.pb\.\w+$/

const MAX_BYTES = 1024 * 1024

/** Folders that hold dependencies or build output in any language */
export const EXCLUDED_DIRS = [
  'node_modules',
  'dist',
  'build',
  '.git',
  'coverage',
  '.specter',
  'vendor',
  'venv',
  'target',
  'site-packages',
  '__pycache__',
  'generated',
]
const IN_EXCLUDED_DIR = new RegExp(
  `(^|/)(${EXCLUDED_DIRS.map((d) => d.replace('.', '\\.')).join('|')})/`
)

/** True when Specter reads complexity and imports from this file */
export function isParsed(filePath: string): boolean {
  return PARSED.test(filePath)
}

/** True for a source file that gets a file node but no complexity, symbols or imports */
export function isUnparsedSource(filePath: string): boolean {
  const file = filePath.split(path.sep).join('/')
  return UNPARSED.test(file) && !UNPARSED_SKIP.test(file) && !IN_EXCLUDED_DIR.test(file)
}

/** True for any file that gets a file node, tests in unparsed languages aside */
export function isSourceFile(filePath: string): boolean {
  return isParsed(filePath) || isUnparsedSource(filePath)
}

/** False when the scan has files but none that Specter can measure for complexity */
export function hasMeasuredCode(graph: Pick<KnowledgeGraph, 'metadata'>): boolean {
  const languages = Object.keys(graph.metadata.languages)
  return (
    languages.length === 0 ||
    languages.some((l) => ['typescript', 'tsx', 'javascript', 'jsx'].includes(l))
  )
}

/**
 * Source files in languages Specter does not parse, relative to rootDir. In a git
 * repository, ignored files are left out.
 */
export async function findUnparsedFiles(rootDir: string): Promise<string[]> {
  let files: string[]
  try {
    const listed = await simpleGit(rootDir).raw([
      '-c',
      'core.quotePath=false',
      'ls-files',
      '--cached',
      '--others',
      '--exclude-standard',
    ])
    files = [...new Set(listed.split('\n'))]
  } catch {
    files = await fg(`**/*.{${Object.keys(UNPARSED_LANGUAGES).join(',')}}`, {
      cwd: rootDir,
      ignore: EXCLUDED_DIRS.map((d) => `**/${d}/**`),
      followSymbolicLinks: false,
    })
  }
  return files.filter(isUnparsedSource).map(path.normalize)
}

// O_NOFOLLOW makes opening a link fail, and O_NONBLOCK stops a pipe from hanging the scan.
// Windows has neither.
const OPEN_FLAGS =
  fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0)

/** File nodes for unparsed files that exist. Links and very large files are left out. */
export function createUnparsedNodes(rootDir: string, files: Iterable<string>): FileNode[] {
  const nodes: FileNode[] = []
  for (const filePath of files) {
    let fd: number | undefined
    try {
      // Check and read the same open file, so it cannot be swapped in between
      const full = path.join(rootDir, filePath)
      fd = fs.openSync(full, OPEN_FLAGS)
      const stats = fs.fstatSync(fd)
      if (!stats.isFile() || stats.size > MAX_BYTES) continue
      // For Windows, where the open above follows links
      if (fs.lstatSync(full).isSymbolicLink()) continue
      const lineCount = fs.readFileSync(fd, 'utf-8').split('\n').length
      nodes.push({
        id: filePath,
        type: 'file',
        name: path.basename(filePath),
        filePath,
        lineStart: 1,
        lineEnd: lineCount,
        exported: false,
        language: UNPARSED_LANGUAGES[path.extname(filePath).slice(1)] ?? 'other',
        lineCount,
        importCount: 0,
        exportCount: 0,
      })
    } catch {
      // Deleted, unreadable or a link: no node
    } finally {
      if (fd !== undefined) fs.closeSync(fd)
    }
  }
  return nodes
}
