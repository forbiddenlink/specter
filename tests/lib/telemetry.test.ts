import { afterEach, describe, expect, it, vi } from 'vitest'

describe('initTelemetry without the optional OpenTelemetry SDK', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.doUnmock('@opentelemetry/sdk-node')
    vi.restoreAllMocks()
    vi.resetModules()
  })

  it('warns with an install command instead of rejecting', async () => {
    vi.stubEnv('OTEL_ENABLED', 'true')
    vi.doMock('@opentelemetry/sdk-node', () => {
      throw new Error("Cannot find package '@opentelemetry/sdk-node'")
    })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    const { initTelemetry, OTEL_SDK_PACKAGES } = await import('../../src/lib/telemetry.js')
    await expect(initTelemetry()).resolves.toBeUndefined()

    expect(warn).toHaveBeenCalledOnce()
    expect(warn.mock.calls[0]?.[0]).toContain(`npm install ${OTEL_SDK_PACKAGES.join(' ')}`)
  })

  it('does nothing when tracing is not enabled', async () => {
    vi.stubEnv('OTEL_ENABLED', '')
    vi.stubEnv('OTEL_EXPORTER_OTLP_ENDPOINT', '')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    const { initTelemetry } = await import('../../src/lib/telemetry.js')
    await initTelemetry()

    expect(warn).not.toHaveBeenCalled()
  })
})
