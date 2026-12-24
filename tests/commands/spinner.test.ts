import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSpinner } from '../../src/commands/types.js'

describe('createSpinner without a terminal', () => {
  const isTTY = process.stdout.isTTY

  afterEach(() => {
    process.stdout.isTTY = isTTY
    vi.restoreAllMocks()
  })

  it.each(['fail', 'warn', 'info'] as const)('prints the %s reason to stderr', (method) => {
    process.stdout.isTTY = false
    const stdout = vi.spyOn(console, 'log').mockImplementation(() => {})
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => {})

    createSpinner('Working...').start()[method]('Another scan is already running.')

    expect(stderr).toHaveBeenCalledWith('Another scan is already running.')
    expect(stdout).toHaveBeenCalledTimes(1)
  })
})
