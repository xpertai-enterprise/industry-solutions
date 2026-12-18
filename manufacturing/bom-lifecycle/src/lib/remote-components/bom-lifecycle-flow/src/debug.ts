interface DebugConfig { enabled: boolean; production: boolean }

let config: DebugConfig = { enabled: false, production: true }

export function configureDebug(next: DebugConfig) {
  const queryEnabled = new URLSearchParams(globalThis.location?.search ?? '').get('xpertDebug') === 'bom-lifecycle-flow'
  config = {
    enabled: next.enabled || queryEnabled,
    production: next.production
  }
}

export const debugLogger = {
  debug(event: string, data?: Record<string, string | number | boolean | null>) {
    if (config.enabled) console.debug(`[bom-lifecycle-flow] ${event}`, redact(data))
  },
  warn(event: string, data?: Record<string, string | number | boolean | null>) {
    console.warn(`[bom-lifecycle-flow] ${event}`, redact(data))
  },
  error(event: string, data?: Record<string, string | number | boolean | null>) {
    console.error(`[bom-lifecycle-flow] ${event}`, redact(data))
  }
}

function redact(data?: Record<string, string | number | boolean | null>) {
  if (!data) return undefined
  return Object.fromEntries(Object.entries(data).filter(([key]) => !/(token|tenant|organization|secret|snapshot)/i.test(key)))
}
