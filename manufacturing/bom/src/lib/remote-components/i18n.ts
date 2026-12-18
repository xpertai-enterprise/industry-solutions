export const REMOTE_LOCALES = ['en-US', 'zh-Hans'] as const

export type RemoteLocale = (typeof REMOTE_LOCALES)[number]
export type PlatformLocaleKey = 'en_US' | 'zh_Hans'
export type RemoteMessageCatalog = Readonly<Record<string, string>>

export interface PlatformLocalizedText {
  en_US?: string
  zh_Hans?: string
}

type CatalogShape<TCatalog extends object> = {
  readonly [TKey in keyof TCatalog]: TCatalog[TKey] extends string
    ? string
    : TCatalog[TKey] extends object
      ? CatalogShape<TCatalog[TKey]>
      : never
}

export type RemoteMessageCatalogs<TCatalog extends object> = Readonly<{
  'en-US': TCatalog
  'zh-Hans': CatalogShape<TCatalog>
}>

type FlatRemoteMessageCatalogs<TCatalog extends RemoteMessageCatalog> = Readonly<{
  'en-US': TCatalog
  'zh-Hans': { readonly [TKey in keyof TCatalog]: string }
}>

export interface RemoteI18n<TCatalog extends RemoteMessageCatalog> {
  locale: RemoteLocale
  messages: CatalogShape<TCatalog>
  t<TKey extends keyof TCatalog & string>(key: TKey, params?: Readonly<Record<string, string | number>>): string
  formatDate(value: Date | number | string, options?: Intl.DateTimeFormatOptions): string
  formatNumber(value: number, options?: Intl.NumberFormatOptions): string
  formatCurrency(value: number, currency: string, options?: Omit<Intl.NumberFormatOptions, 'style' | 'currency'>): string
  formatPercent(value: number, options?: Omit<Intl.NumberFormatOptions, 'style'>): string
}

const PLATFORM_LOCALE_KEYS: Readonly<Record<RemoteLocale, PlatformLocaleKey>> = {
  'en-US': 'en_US',
  'zh-Hans': 'zh_Hans'
}

/**
 * Normalize host locale input at the remote-component boundary.
 * Traditional Chinese is deliberately not collapsed into Simplified Chinese;
 * until a zh-Hant catalog exists it follows the documented English fallback.
 */
export function normalizeRemoteLocale(value?: string | null): RemoteLocale {
  const normalized = value?.trim().replace(/_/g, '-').toLowerCase()
  if (!normalized) return 'en-US'
  if (normalized === 'zh' || normalized === 'zh-cn' || normalized === 'zh-sg' || normalized === 'zh-my' || normalized.startsWith('zh-hans')) return 'zh-Hans'
  if (normalized === 'en' || normalized.startsWith('en-')) return 'en-US'
  return 'en-US'
}

export function defineRemoteMessages<const TCatalog extends object>(
  catalogs: RemoteMessageCatalogs<TCatalog>
): RemoteMessageCatalogs<TCatalog> {
  return catalogs
}

export function getRemoteMessages<TCatalog extends object>(
  catalogs: RemoteMessageCatalogs<TCatalog>,
  locale: RemoteLocale
): CatalogShape<TCatalog> {
  return catalogs[locale] as CatalogShape<TCatalog>
}

export function createRemoteI18n<TCatalog extends RemoteMessageCatalog>(
  catalogs: FlatRemoteMessageCatalogs<TCatalog>,
  locale: RemoteLocale
): RemoteI18n<TCatalog> {
  const messages = catalogs[locale] as unknown as CatalogShape<TCatalog>
  return {
    locale,
    messages,
    t: (key, params) => formatRemoteMessage(messages[key] as string, params),
    formatDate: (value, options = { dateStyle: 'short' }) => formatRemoteDate(value, locale, options),
    formatNumber: (value, options) => new Intl.NumberFormat(locale, options).format(value),
    formatCurrency: (value, currency, options) => new Intl.NumberFormat(locale, { ...options, style: 'currency', currency }).format(value),
    formatPercent: (value, options) => new Intl.NumberFormat(locale, { ...options, style: 'percent' }).format(value)
  }
}

export function selectLocalized<TValue>(
  values: Readonly<Record<RemoteLocale, TValue>>,
  locale: RemoteLocale
): TValue {
  return values[locale]
}

export function toPlatformLocaleKey(locale: RemoteLocale): PlatformLocaleKey {
  return PLATFORM_LOCALE_KEYS[locale]
}

export function fromPlatformLocaleKey(locale?: string | null): RemoteLocale {
  return normalizeRemoteLocale(locale)
}

export function pickLocalizedText(
  message: unknown,
  locale: RemoteLocale,
  fallback = ''
): string {
  if (typeof message === 'string') return message
  if (!isPlainObject(message)) return fallback
  const preferred = message[toPlatformLocaleKey(locale)]
  if (typeof preferred === 'string' && preferred) return preferred
  const english = message['en_US']
  if (typeof english === 'string' && english) return english
  const chinese = message['zh_Hans']
  if (typeof chinese === 'string' && chinese) return chinese
  return fallback
}

export function formatRemoteDate(
  value: Date | number | string,
  locale: RemoteLocale,
  options: Intl.DateTimeFormatOptions = { dateStyle: 'short' },
  fallback = '—'
): string {
  if (value === '') return fallback
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.valueOf()) ? (typeof value === 'string' ? value : fallback) : new Intl.DateTimeFormat(locale, options).format(date)
}

export function formatRemoteMessage(template: string, params?: Readonly<Record<string, string | number>>): string {
  if (!params) return template
  return template.replace(/\{([A-Za-z][A-Za-z0-9_]*)\}/g, (match, key: string) => {
    const value = params[key]
    return value === undefined ? match : String(value)
  })
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
