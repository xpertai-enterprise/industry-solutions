import { catalogDeclarationSchema, catalogDeclarationTimeIssues, type CatalogDeclaration } from '../../../domain/material-catalog'
import type { JsonObject } from '../../bom-lifecycle-flow/src/bridge'
import { catalogText, type Locale } from './i18n'

export interface CatalogForm {
  namespace: string; title: string; plants: string; materialClasses: string
  exportedAt: string; validUntil: string; expectedCount: string; complete: boolean
}
export const emptyCatalogForm = (): CatalogForm => ({ namespace: '', title: '', plants: '', materialClasses: '', exportedAt: '', validUntil: '', expectedCount: '', complete: false })
export const toLocalDateTime = (value: string) => {
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19) : ''
}
export function validateCatalogForm(form: CatalogForm, now = Date.now()) {
  const iso = (value: string) => Number.isFinite(new Date(value).getTime()) ? new Date(value).toISOString() : ''
  const split = (value: string) => value.split(/[,，]/).map(s => s.trim()).filter(Boolean)
  const declaration = { ...form, plants: split(form.plants), materialClasses: split(form.materialClasses), exportedAt: iso(form.exportedAt), validUntil: iso(form.validUntil), expectedCount: Number(form.expectedCount) }
  const parsed = catalogDeclarationSchema.safeParse(declaration)
  const errors: Partial<Record<keyof CatalogForm, string>> = {}
  if (!parsed.success) for (const issue of parsed.error.issues) {
    if (issue.message === 'catalog_scope_duplicate') {
      for (const field of ['plants', 'materialClasses'] as const) if (new Set(declaration[field]).size !== declaration[field].length) errors[field] = issue.message
    } else {
      const field = String(issue.path[0]) as keyof CatalogForm
      if (field in form) errors[field] = issue.message.startsWith('catalog_') ? issue.message : 'catalog_field_invalid'
    }
  }
  for (const issue of catalogDeclarationTimeIssues(declaration, now)) errors[issue.field] = issue.code
  return { errors, declaration: parsed.success ? parsed.data : undefined }
}
export function checkedCatalogAction(response: JsonObject, locale: Locale): JsonObject {
  if (response['success'] !== true) {
    const value = response['message']
    const messages = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
    const keys = locale === 'zh-Hans' ? ['zh_Hans', 'zh-Hans', 'en_US', 'en-US'] : ['en_US', 'en-US', 'zh_Hans', 'zh-Hans']
    const message = typeof value === 'string' && value.trim() ? value : keys.map(key => messages[key]).find(text => typeof text === 'string' && text.trim())
    throw new Error(catalogText(locale, typeof message === 'string' ? message : 'failed'))
  }
  const data = response['data']
  return data && typeof data === 'object' && !Array.isArray(data) ? data : {}
}
export function formFromDeclaration(declaration: CatalogDeclaration): CatalogForm {
  return { ...declaration, plants: declaration.plants.join(', '), materialClasses: declaration.materialClasses.join(', '), exportedAt: toLocalDateTime(declaration.exportedAt), validUntil: toLocalDateTime(declaration.validUntil), expectedCount: String(declaration.expectedCount) }
}
