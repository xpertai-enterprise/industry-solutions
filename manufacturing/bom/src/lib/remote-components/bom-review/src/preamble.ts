import { bomArtifactSlug } from '../../../artifact-names'

export const CHANNEL = 'xpertai.remote_component'
export const VERSION = 1
export const BOM_REVIEW_VIEW_KEY = 'review'
export const BOM_PRODUCT_PROFILE_VIEW_KEY = 'profile'
export const BOM_PRODUCT_PROFILE_PUBLIC_VIEW_KEY_SUFFIX = '__profile'
export const BOM_TECHNICAL_NOTICE_VIEW_KEY = 'technical-notice'
export const BOM_TECHNICAL_NOTICE_PUBLIC_VIEW_KEY_SUFFIX = '__technical-notice'
export const ACTIVE_TAB_STORAGE_PREFIX = `${bomArtifactSlug('document-intake')}.activeTab.v3`
export const REVIEW_ACTIVE_TABS = ['process', 'contracts', 'matches']
export const PROFILE_ACTIVE_TABS = ['productProfiles', 'materialMaster']
export const TECHNICAL_NOTICE_ACTIVE_TABS = ['technicalNotices']
export const DEFAULT_REVIEW_ACTIVE_TAB = 'process'
export const DEFAULT_PROFILE_ACTIVE_TAB = 'productProfiles'
export const DEFAULT_TECHNICAL_NOTICE_ACTIVE_TAB = 'technicalNotices'
