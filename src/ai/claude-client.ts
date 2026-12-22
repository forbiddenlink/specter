/**
 * Claude AI Client for Specter
 *
 * Provides AI-powered code reasoning capabilities using the Anthropic API.
 */

import Anthropic from '@anthropic-ai/sdk'

/**
 * Check if AI features are enabled by verifying the API key is set
 */
export function isAIEnabled(): boolean {
  return Boolean(process.env['ANTHROPIC_API_KEY'])
}

/**
 * Reason about code using Claude AI
 *
 * @param prompt - The question or task to perform
 * @param context - Code or context to reason about
 * @returns AI-generated analysis or fallback message if API key not set
 */
export async function reasonAboutCode(prompt: string, context: string): Promise<string> {
  if (!isAIEnabled()) {
    return 'AI features are not available. Set ANTHROPIC_API_KEY environment variable to enable.'
  }

  try {
    const client = new Anthropic()

    const message = await client.messages.create({
      model: 'claude-sonnet-5',
      // Adaptive thinking is on by default and counts against max_tokens.
      max_tokens: 16000,
      messages: [
        {
          role: 'user',
          // Long context first, question last: the model answers the final instruction best.
          content: `<context>\n${context}\n</context>\n\n${prompt}`,
        },
      ],
    })

    // A thinking block can come first, so select text blocks by type.
    const text = message.content.map((block) => (block.type === 'text' ? block.text : '')).join('')

    if (!text.trim() || message.stop_reason === 'refusal') {
      return `Error: Claude returned no usable answer (stop_reason: ${message.stop_reason}).`
    }

    if (
      message.stop_reason === 'max_tokens' ||
      message.stop_reason === 'model_context_window_exceeded'
    ) {
      return `${text}\n\n[Truncated: Claude hit a length limit, so this answer is incomplete.]`
    }

    return text
  } catch (error) {
    if (error instanceof Anthropic.APIError) {
      if (error.status === 401) {
        return 'Invalid API key. Please check your ANTHROPIC_API_KEY environment variable.'
      }
      if (error.status === 429) {
        return 'Rate limit exceeded. Please try again later.'
      }
      return `API error: ${error.message}`
    }

    if (error instanceof Error) {
      return `Error: ${error.message}`
    }

    return 'An unexpected error occurred while processing your request.'
  }
}
