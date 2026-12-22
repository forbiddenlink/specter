import { beforeEach, describe, expect, it, vi } from 'vitest'

const createMock = vi.fn()

vi.mock('@anthropic-ai/sdk', () => {
  class APIError extends Error {
    status?: number
  }
  class Anthropic {
    static APIError = APIError
    messages = { create: createMock }
  }
  return { default: Anthropic }
})

import { reasonAboutCode } from '../../src/ai/claude-client.js'

describe('reasonAboutCode', () => {
  beforeEach(() => {
    createMock.mockReset()
    createMock.mockResolvedValue({ content: [{ type: 'text', text: 'answer' }] })
    process.env['ANTHROPIC_API_KEY'] = 'test-key'
  })

  it('puts the context first in <context> tags and the prompt last', async () => {
    const result = await reasonAboutCode('What does this do?', 'const x = 1')

    expect(result).toBe('answer')
    const content = createMock.mock.calls[0]?.[0].messages[0].content as string
    expect(content.startsWith('<context>')).toBe(true)
    expect(content).toBe('<context>\nconst x = 1\n</context>\n\nWhat does this do?')
    expect(content.endsWith('What does this do?')).toBe(true)
  })

  it('leaves room for thinking tokens', async () => {
    await reasonAboutCode('q', 'c')

    expect(createMock.mock.calls[0]?.[0].max_tokens).toBeGreaterThanOrEqual(16000)
  })

  it('joins the text blocks and skips the thinking block', async () => {
    createMock.mockResolvedValue({
      stop_reason: 'end_turn',
      content: [
        { type: 'thinking', thinking: '' },
        { type: 'text', text: 'first ' },
        { type: 'text', text: 'second' },
      ],
    })

    expect(await reasonAboutCode('q', 'c')).toBe('first second')
  })

  it.each(['max_tokens', 'model_context_window_exceeded'])(
    'marks a reply cut off by %s as truncated',
    async (stopReason) => {
      createMock.mockResolvedValue({
        stop_reason: stopReason,
        content: [{ type: 'text', text: 'partial' }],
      })

      const result = await reasonAboutCode('q', 'c')

      expect(result).toContain('partial')
      expect(result).toContain('[Truncated:')
    }
  )

  it.each([
    ['max_tokens', [{ type: 'thinking', thinking: '' }]],
    ['end_turn', []],
    ['refusal', [{ type: 'text', text: 'partial' }]],
  ])('returns an error for %s with no usable answer', async (stopReason, content) => {
    createMock.mockResolvedValue({ stop_reason: stopReason, content })

    const result = await reasonAboutCode('q', 'c')

    expect(result).toBe(`Error: Claude returned no usable answer (stop_reason: ${stopReason}).`)
  })
})
