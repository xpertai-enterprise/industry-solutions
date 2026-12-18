import type { JsonObject, JsonValue } from '../bridge'

export function actionMessage(result: JsonObject, locale: 'en-US' | 'zh-Hans') {
  const value = result['message']
  if (typeof value === 'string') return value.trim()
  const messages = jsonObject(value)
  if (!messages) return ''
  const keys = locale === 'zh-Hans'
    ? ['zh_Hans', 'zh-Hans', 'en_US', 'en-US']
    : ['en_US', 'en-US', 'zh_Hans', 'zh-Hans']
  for (const key of keys) {
    const message = stringMessage(messages[key])
    if (message) return message
  }
  return Object.values(messages).map(stringMessage).find(Boolean) ?? ''
}

function jsonObject(value: JsonValue | undefined): JsonObject | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : undefined
}

function stringMessage(value: JsonValue | undefined) {
  return typeof value === 'string' ? value.trim() : ''
}
