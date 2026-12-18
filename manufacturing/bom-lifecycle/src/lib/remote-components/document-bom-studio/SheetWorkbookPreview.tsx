import * as React from 'react'
import { LocaleType, mergeLocales, type Univer } from '@univerjs/core'
import { FUniver } from '@univerjs/core/lib/facade'
import { UniverSheetsCorePreset } from '@univerjs/preset-sheets-core'
import CoreEnUS from '@univerjs/preset-sheets-core/locales/en-US'
import CoreZhCN from '@univerjs/preset-sheets-core/locales/zh-CN'
import '@univerjs/preset-sheets-core/lib/index.css'
import { defaultTheme } from '@univerjs/themes'
import { createUniver } from '@univerjs/presets'
import { SetSelectionsOperation } from '@univerjs/sheets'
import type { WorkBook } from 'xlsx'
import { convertWorkbookData, findSheetQuoteMatches, findSheetTermMatches } from './sheet-workbook'

const LOCALES = { [LocaleType.EN_US]: mergeLocales(CoreEnUS), [LocaleType.ZH_CN]: mergeLocales(CoreZhCN) }

interface Session { univer: Univer; univerAPI: FUniver }

export function SheetWorkbookPreview({ book, query, quote, onStatus }: { book: WorkBook; query: string; quote: string; onStatus?: (text: string) => void }) {
  const ref = React.useRef<HTMLDivElement>(null)
  const session = React.useRef<Session>()
  const [ready, setReady] = React.useState(0)
  React.useEffect(() => {
    const container = ref.current
    if (!container) return
    // Preset mode: createUniver assembles the plugin graph with its own DI scopes;
    // registering the preset plugins manually misses sheets-ui render controllers.
    const instance = createUniver({
      locale: document.documentElement.lang?.toLowerCase().startsWith('zh') ? LocaleType.ZH_CN : LocaleType.EN_US,
      locales: LOCALES, theme: defaultTheme,
      darkMode: document.documentElement.classList.contains('dark'),
      presets: [UniverSheetsCorePreset({ container, header: false, toolbar: false, formulaBar: true, footer: { sheetBar: true, statisticBar: true, menus: false, zoomSlider: true, addSheetButtonConfig: { show: false } } })]
    })
    session.current = instance
    const workbook = instance.univerAPI.createWorkbook(convertWorkbookData(book))
    void workbook.getWorkbookPermission().setReadOnly().catch(() => undefined)
    setReady((value) => value + 1)
    return () => { session.current = undefined; instance.univer.dispose() }
  }, [book])
  React.useEffect(() => {
    const instance = session.current
    if (!instance || !ready) return
    const workbook = instance.univerAPI.getActiveWorkbook()
    if (!workbook) return
    let cancelled = false
    let timer = 0
    // The scroll-render controller registers with the render unit asynchronously;
    // locating evidence before that unit exists throws, so retry until it lands.
    const run = (attempt: number) => {
      if (cancelled) return
      try {
        const matches = [...findSheetQuoteMatches(book, quote), ...findSheetTermMatches(book, query)]
        const sheetId = (name: string) => workbook.getSheetBySheetId(`sheet-${book.SheetNames.indexOf(name)}`)
        const first = matches[0]
        if (first) {
          const target = sheetId(first.sheet)
          if (target && target.getSheetName() !== workbook.getActiveSheet().getSheetName()) workbook.setActiveSheet(target)
          // Selections are view state: they highlight matches without touching cells, so read-only protection never interferes.
          const grouped = new Map<string, typeof matches>()
          matches.forEach((match) => grouped.set(match.sheet, [...grouped.get(match.sheet) ?? [], match]))
          for (const [name, list] of grouped) {
            const sheet = sheetId(name)
            if (!sheet) continue
            void instance.univerAPI.executeCommand(SetSelectionsOperation.id, {
              unitId: workbook.getId(), subUnitId: sheet.getSheetId(), reveal: true,
              selections: list.map((match) => {
                const range = { startRow: match.row, startColumn: match.column, endRow: match.row, endColumn: match.column }
                return { range, primary: { ...range, row: match.row, column: match.column } }
              })
            })
          }
          target?.scrollToCell(first.row, first.column)
        }
        onStatus?.(matches.length ? `已定位 ${matches.length} 处${matches.length >= 50 ? '（仅显示前 50 处）' : ''}${first ? ` · ${first.sheet} 第 ${first.row + 1} 行` : ''}` : query || quote ? '未在原文件中找到匹配内容。' : '')
      } catch {
        if (attempt < 4) timer = window.setTimeout(() => run(attempt + 1), 350)
      }
    }
    timer = window.setTimeout(() => run(0), 300)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [ready, book, query, quote])
  return <div ref={ref} className="min-h-96 flex-1 original-sheet-univer" data-testid="original-sheet-univer" />
}
