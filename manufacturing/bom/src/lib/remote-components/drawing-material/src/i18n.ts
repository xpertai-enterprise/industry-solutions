export type {
  PlatformLocalizedText,
  PlatformLocaleKey,
  RemoteLocale as DrawingMaterialLocale
} from '../../i18n'

export {
  createRemoteI18n,
  defineRemoteMessages,
  formatRemoteMessage,
  getRemoteMessages,
  formatRemoteDate,
  fromPlatformLocaleKey,
  normalizeRemoteLocale as normalizeDrawingMaterialLocale,
  pickLocalizedText,
  selectLocalized,
  toPlatformLocaleKey
} from '../../i18n'
