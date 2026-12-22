import { createElement, useSyncExternalStore, type ReactNode } from 'react'

type Locale = 'en' | 'zh-Hans'
type Catalog = Record<string, string>
type Values = Record<string, string | number>
interface LocaleStore {
  subscribe(listener: () => void): () => void
  getLocale(): Locale
}

export function createRemoteI18n<Key extends string>(
  messages: Record<Locale, Record<Key, string>>,
  fallback: Locale = 'en'
) {
  let locale = fallback
  const listeners = new Set<() => void>()
  const catalogs: Record<Locale, Catalog> = messages
  for (const key of new Set([...Object.keys(messages.en), ...Object.keys(messages['zh-Hans'])])) {
    if (!messages.en.hasOwnProperty(key) || !messages['zh-Hans'].hasOwnProperty(key)) {
      throw new Error('Missing translation for ' + key)
    }
  }
  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    getLocale: () => locale,
    setLocale(input?: string) {
      const tag = input?.replace(/_/g, '-').toLowerCase() ?? ''
      const next = /^zh($|-hans|-cn|-sg)/.test(tag) ? 'zh-Hans' :
        /^(en($|-)|zh-(hant|tw|hk|mo))/.test(tag) ? 'en' : fallback
      if (next === locale) return
      locale = next
      listeners.forEach(notify => notify())
    },
    t(key: Key, values: Values = {}) {
      const catalog = catalogs[locale]
      const plural = typeof values.count === 'number' ?
        catalog[key + '_' + new Intl.PluralRules(locale).select(values.count)] : undefined
      return (plural ?? catalog[key] ?? key).replace(/\{\{(\w+)\}\}/g,
        (match, name: string) => values[name] == null ? match : String(values[name]))
    },
    date: (value: string | number | Date, options?: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat(locale, options).format(new Date(value)),
    number: (value: number, options?: Intl.NumberFormatOptions) =>
      new Intl.NumberFormat(locale, options).format(value)
  }
}

export function useRemoteLocale(i18n: LocaleStore) {
  return useSyncExternalStore(i18n.subscribe, i18n.getLocale, i18n.getLocale)
}

export function RemoteI18nProvider({ i18n, children }: { i18n: LocaleStore; children: ReactNode }) {
  const lang = useRemoteLocale(i18n)
  return createElement('div', { lang, style: { display: 'contents' } }, children)
}
