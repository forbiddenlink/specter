import { describe, expect, it } from 'vitest'
import { generateShareUrls } from '../src/export-png.js'

const COMMANDS = ['health', 'roast', 'wrapped', 'achievements', 'dna', 'tinder', 'cost', 'other']

describe('generateShareUrls', () => {
  it.each(COMMANDS)('points people to the real repository for %s', (command) => {
    const { raw, twitter, linkedin } = generateShareUrls(command)
    expect(raw).toContain('github.com/forbiddenlink/specter')
    expect(twitter).toContain(encodeURIComponent('github.com/forbiddenlink/specter'))
    expect(new URL(linkedin).searchParams.get('url')).toBe(
      'https://github.com/forbiddenlink/specter'
    )
  })
})
