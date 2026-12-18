import * as XLSX from 'xlsx'
import { superBomTerminologySchema, type SuperBomTerm } from '../../../domain/super-bom-terminology'

export function exportTerminologyExcel(entries: SuperBomTerm[], headers: [string, string]): Uint8Array {
  const terms = superBomTerminologySchema.parse(entries)
  const sheet = XLSX.utils.aoa_to_sheet([headers, ...terms.map(term => [term.canonicalTerm, term.aliases.join('\n')])])
  sheet['!cols'] = [{wch: 32}, {wch: 90}]
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, sheet, 'Terminology')
  return new Uint8Array(XLSX.write(workbook, {type: 'array', bookType: 'xlsx'}))
}
export function importTerminologyExcel(bytes: ArrayBuffer, current: SuperBomTerm[]): SuperBomTerm[] {
  if (bytes.byteLength > 10 * 1024 * 1024) throw new Error('terminology_file_too_large')
  const workbook = XLSX.read(bytes, {type: 'array', sheetRows: 502})
  const sheet = workbook.Sheets[workbook.SheetNames[0]]
  if (!sheet) throw new Error('terminology_invalid_workbook')
  for (const [key, cell] of Object.entries(sheet)) if (!key.startsWith('!') && cell?.f) throw new Error('terminology_formula_not_allowed')
  const rows = XLSX.utils.sheet_to_json<(string | number | boolean | null)[]>(sheet, {header: 1, defval: '', raw: false, blankrows: false})
  const header = rows.shift()?.map(value => String(value).trim())
  if (!header || !['最终术语', 'Canonical term'].includes(header[0]) || !['等价术语', 'Equivalent terms'].includes(header[1])) throw new Error('terminology_invalid_headers')
  const imported = superBomTerminologySchema.parse(rows.map(row => ({canonicalTerm: String(row[0] ?? '').trim(), aliases: String(row[1] ?? '').split(/\r?\n/).map(value => value.trim()).filter(Boolean)})))
  const merged = [...current]
  for (const term of imported) {
    const index = merged.findIndex(item => item.canonicalTerm === term.canonicalTerm)
    if (index < 0) merged.push(term); else merged[index] = term
  }
  return superBomTerminologySchema.parse(merged)
}
