import { pickLocalizedText, type DrawingMaterialLocale } from './i18n'

interface ActionResultLike {
  success?: unknown
  message?: unknown
}

export function notifySuccessfulAction(
  result: ActionResultLike,
  locale: DrawingMaterialLocale,
  notify: (message: string) => void
): string | undefined {
  if (result.success !== true) return undefined
  const message = pickLocalizedText(result.message, locale).trim()
  if (!message) return undefined
  notify(message)
  return message
}
