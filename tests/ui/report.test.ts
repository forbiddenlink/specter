import { describe, expect, it } from 'vitest'
import { parseReport, stripEmoji } from '../../src/ui/report.js'

describe('stripEmoji', () => {
  it('removes emoji and keeps the words', () => {
    expect(stripEmoji('🔥 Hot file ⚠️ careful')).toMatch(/^Hot file\s+careful$/)
  })

  it('leaves code, arrows and accents alone', () => {
    expect(stripEmoji('src/a.ts -> é 100%')).toBe('src/a.ts -> é 100%')
  })
})

describe('parseReport', () => {
  it('turns a drawn box into a title and drops the borders', () => {
    const lines = parseReport(
      ['+--------------------+', '|  BUS FACTOR        |', '+--------------------+', 'body'].join(
        '\n'
      )
    )
    expect(lines[0]).toEqual({ kind: 'title', text: 'Bus factor' })
    expect(lines.at(-1)).toEqual({ kind: 'text', text: 'body' })
    expect(lines.map((l) => l.text).join('')).not.toMatch(/[+|]|---/)
  })

  it('turns an ALL CAPS line into a sentence-case heading', () => {
    expect(parseReport('intro\n\nRECOMMENDATIONS\n-----------\n  do it')).toContainEqual({
      kind: 'heading',
      text: 'Recommendations',
    })
  })
})
