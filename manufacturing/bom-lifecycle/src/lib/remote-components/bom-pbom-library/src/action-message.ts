import type { JsonObject } from '../../bom-lifecycle-flow/src/bridge'

export const PBOM_DOMAIN_INDEX_TIMEOUT_MS = 180_000

function isPlainObject(value: unknown): value is JsonObject {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function textValue(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

export function readActionMessage(value: unknown, locale: 'zh-Hans' | 'en-US' = 'zh-Hans'): string {
  if (typeof value === 'string') return value
  if (isPlainObject(value)) {
    return locale === 'en-US'
      ? textValue(value['en_US']) || textValue(value['zh_Hans'])
      : textValue(value['zh_Hans']) || textValue(value['en_US'])
  }
  return ''
}

export function pickDefaultSuperBomVersionId(options: JsonObject[], pkg?: JsonObject): string {
  if (!options.length) return ''
  const first =
    pkg?.['format'] === 'pbom-object-features-batch' && Array.isArray(pkg['packages']) && isPlainObject(pkg['packages'][0])
      ? pkg['packages'][0]
      : pkg
  const binding = isPlainObject(first?.['binding']) ? first['binding'] : undefined
  const versionId = textValue(binding?.['versionId'])
  const contentHash = textValue(binding?.['contentHash'])
  if (versionId) {
    const byId = options.find((option) => textValue(option['id']) === versionId)
    if (byId) return textValue(byId['id'])
  }
  if (contentHash) {
    const byHash = options.find((option) => textValue(option['contentHash']) === contentHash)
    if (byHash) return textValue(byHash['id'])
  }
  return textValue(options[0]?.['id'])
}
