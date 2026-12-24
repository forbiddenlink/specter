/**
 * One output style for every report command: a plain title, plain section
 * headings, no boxes, no emoji.
 */

import chalk from 'chalk'

// ✓ ✗ and arrows are text symbols that carry meaning, so they stay
const EMOJI =
  /(?![©®™↔↕ℹ✓✔✖✗▶◀])\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})*(?:\u200D\p{Extended_Pictographic}\uFE0F?)*[ ]{0,2}|\uFE0F/gu
const RULE = /^[\s─━═=-]*[─━═=-]{10,}\s*$/
const BOX_TOP = /^\s*[┏╔╭┌][━═─]{10,}[┓╗╮┐]\s*$/
const BOX_BOTTOM = /^\s*[┗╚╰└][━═─]{10,}[┛╝╯┘]\s*$/
// ASCII boxes use the same line for top and bottom
const BOX_ASCII = /^\s*\+-{10,}\+\s*$/
const HEADING = /^[A-Z][A-Z0-9 &'/()?:,-]{3,}$/
const ACRONYMS = /\b(ai|api|ci|dora|mcp|pr|roi)\b/gi

export function stripEmoji(text: string): string {
  return text.replace(EMOJI, '')
}

function sentenceCase(text: string): string {
  if (text !== text.toUpperCase()) return text
  const lower = text.toLowerCase().replace(ACRONYMS, (word) => word.toUpperCase())
  return lower.charAt(0).toUpperCase() + lower.slice(1)
}

export interface ReportLine {
  kind: 'title' | 'heading' | 'text'
  text: string
}

/** Turn a formatted report into plain lines with a title and headings. */
export function parseReport(report: string): ReportLine[] {
  const lines: ReportLine[] = []
  let inBox = false
  let titled = false

  for (const raw of report.split('\n')) {
    if (BOX_ASCII.test(raw)) {
      inBox = !inBox
      continue
    }
    if (BOX_TOP.test(raw)) {
      inBox = true
      continue
    }
    if (BOX_BOTTOM.test(raw)) {
      inBox = false
      continue
    }
    if (RULE.test(raw)) continue

    const text = stripEmoji(raw).trimEnd()
    if (inBox) {
      const content = text.replace(/^\s*[┃║│|]|[┃║│|]\s*$/g, '').trim()
      if (!content) continue
      lines.push({ kind: titled ? 'text' : 'title', text: sentenceCase(content) })
      titled = true
      continue
    }

    if (!text) {
      // Collapse the gaps that removed rules and boxes leave behind
      if (lines.length > 0 && lines.at(-1)?.text !== '') lines.push({ kind: 'text', text: '' })
      continue
    }
    if (!titled) {
      lines.push({ kind: 'title', text: sentenceCase(text.trim()) })
      titled = true
    } else if (HEADING.test(text)) {
      lines.push({ kind: 'heading', text: sentenceCase(text) })
    } else {
      lines.push({ kind: 'text', text })
    }
  }

  while (lines.at(-1)?.text === '') lines.pop()
  return lines
}

export function printReport(report: string): void {
  console.log()
  for (const { kind, text } of parseReport(report)) {
    console.log(text === '' ? '' : `  ${kind === 'text' ? text : chalk.bold(text)}`)
  }
  console.log()
}
