import { describe, expect, it } from 'vitest'
import {
  badgeColorForScore,
  buildEndpointJson,
  buildMarkdownSnippet,
  buildSvgBadge,
} from '../src/badge.js'
import { healthScoreFromComplexity } from '../src/health-score.js'

describe('healthScoreFromComplexity', () => {
  it('matches the health command formula and clamps at zero', () => {
    expect(healthScoreFromComplexity(4)).toBe(80)
    expect(healthScoreFromComplexity(100)).toBe(0)
  })
})

describe('badgeColorForScore', () => {
  it('maps bands to colours', () => {
    expect(badgeColorForScore(95).name).toBe('green')
    expect(badgeColorForScore(80).name).toBe('green')
    expect(badgeColorForScore(79).name).toBe('yellow')
    expect(badgeColorForScore(60).name).toBe('yellow')
    expect(badgeColorForScore(59).name).toBe('orange')
    expect(badgeColorForScore(40).name).toBe('orange')
    expect(badgeColorForScore(39).name).toBe('red')
    expect(badgeColorForScore(0).name).toBe('red')
  })
})

describe('buildSvgBadge', () => {
  it('contains label and value and is well-formed', () => {
    const svg = buildSvgBadge(82)
    expect(svg.startsWith('<svg')).toBe(true)
    expect(svg.trimEnd().endsWith('</svg>')).toBe(true)
    expect(svg).toContain('specter')
    expect(svg).toContain('health 82')
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"')
    expect(svg).toContain('role="img"')
    // every opened tag is closed or self-closed
    const opens = (svg.match(/<(?!\/|\?|!)[a-zA-Z][^>]*[^/]>/g) ?? []).length
    const closes = (svg.match(/<\/[a-zA-Z]+>/g) ?? []).length
    expect(opens).toBe(closes)
  })

  it('uses a distinct colour per band', () => {
    const fills = [90, 70, 50, 10].map((s) => buildSvgBadge(s))
    const colors = [90, 70, 50, 10].map((s) => badgeColorForScore(s).hex)
    expect(new Set(colors).size).toBe(4)
    fills.forEach((svg, i) => {
      expect(svg).toContain(`fill="${colors[i]}"`)
    })
  })

  it('is deterministic', () => {
    expect(buildSvgBadge(82)).toBe(buildSvgBadge(82))
  })

  it('rounds and clamps the score', () => {
    expect(buildSvgBadge(81.6)).toContain('health 82')
    expect(buildSvgBadge(-5)).toContain('health 0')
    expect(buildSvgBadge(140)).toContain('health 100')
  })

  it('escapes text', () => {
    const svg = buildSvgBadge(50, { label: '<a&"b>' })
    expect(svg).not.toContain('<a&')
    expect(svg).toContain('&lt;a&amp;&quot;b&gt;')
  })
})

describe('buildEndpointJson', () => {
  it('has shields.io endpoint shape', () => {
    expect(buildEndpointJson(82)).toEqual({
      schemaVersion: 1,
      label: 'specter',
      message: 'health 82',
      color: 'brightgreen',
    })
    expect(buildEndpointJson(65).color).toBe('yellow')
    expect(buildEndpointJson(45).color).toBe('orange')
    expect(buildEndpointJson(5).color).toBe('red')
  })
})

describe('buildMarkdownSnippet', () => {
  it('links the badge to the npm page', () => {
    const md = buildMarkdownSnippet('specter-health.svg')
    expect(md).toBe(
      '[![specter health](specter-health.svg)](https://www.npmjs.com/package/@purplegumdropz/specter)'
    )
  })
})
