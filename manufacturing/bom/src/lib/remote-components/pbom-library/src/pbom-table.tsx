import * as React from 'react'
import { ArrowDown02Icon, ArrowUp02Icon, ArrowUpDownIcon, Search01Icon } from '@hugeicons/core-free-icons'
import {
  Icon,
  Button,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tooltip,
  TooltipContent,
  TooltipTrigger
} from '@xpert-ai/shadcn-ui'

export type PbomTableColumnKey =
  | 'structureLevel'
  | 'itemNumber'
  | 'description'
  | 'quantity'
  | 'unit'
  | 'version'
  | 'material'

export type PbomTableItem = {
  id: string
  structureLevel: number
  itemNumber: string
  name: string
  chineseDescription: string
  quantity: string
  unit: string
  version: string
  material: string
  sizeOrDimension: string
}

export type PbomTableLabels = Record<PbomTableColumnKey, string> & {
  search: string
  empty: string
  resizeColumn: string
  sortAscending: string
  sortDescending: string
}

type SortState = {
  key: PbomTableColumnKey
  direction: 'asc' | 'desc'
}

type ColumnDefinition = {
  key: PbomTableColumnKey
  defaultWidth: number
  minWidth: number
  value: (item: PbomTableItem) => string | number
  cellClassName?: string
}

const COLUMNS: ColumnDefinition[] = [
  { key: 'structureLevel', defaultWidth: 92, minWidth: 72, value: (item) => item.structureLevel, cellClassName: 'tabular-nums' },
  { key: 'itemNumber', defaultWidth: 220, minWidth: 140, value: (item) => item.itemNumber, cellClassName: 'font-mono' },
  { key: 'description', defaultWidth: 360, minWidth: 180, value: (item) => item.chineseDescription || item.name },
  { key: 'quantity', defaultWidth: 120, minWidth: 90, value: (item) => item.quantity, cellClassName: 'tabular-nums' },
  { key: 'unit', defaultWidth: 100, minWidth: 76, value: (item) => item.unit },
  { key: 'version', defaultWidth: 220, minWidth: 120, value: (item) => item.version },
  { key: 'material', defaultWidth: 280, minWidth: 160, value: (item) => [item.material, item.sizeOrDimension].filter(Boolean).join(' · ') }
]

const DEFAULT_WIDTHS = Object.fromEntries(COLUMNS.map((column) => [column.key, column.defaultWidth])) as Record<
  PbomTableColumnKey,
  number
>

export function PbomTable({ items, labels }: { items: PbomTableItem[]; labels: PbomTableLabels }) {
  const [query, setQuery] = React.useState('')
  const [sort, setSort] = React.useState<SortState | null>(null)
  const [widths, setWidths] = React.useState<Record<PbomTableColumnKey, number>>(DEFAULT_WIDTHS)

  const visibleItems = React.useMemo(() => filterAndSortItems(items, query, sort), [items, query, sort])
  const tableWidth = COLUMNS.reduce((total, column) => total + widths[column.key], 0)

  const toggleSort = React.useCallback((key: PbomTableColumnKey) => {
    setSort((current) => current?.key === key
      ? { key, direction: current.direction === 'asc' ? 'desc' : 'asc' }
      : { key, direction: 'asc' })
  }, [])

  const startResize = React.useCallback((event: React.PointerEvent, column: ColumnDefinition) => {
    event.preventDefault()
    event.stopPropagation()
    const startX = event.clientX
    const startWidth = widths[column.key]
    const onMove = (moveEvent: PointerEvent) => {
      setWidths((current) => ({
        ...current,
        [column.key]: Math.max(column.minWidth, startWidth + moveEvent.clientX - startX)
      }))
    }
    const onEnd = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onEnd)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onEnd)
  }, [widths])

  return <div className="flex min-h-0 flex-1 flex-col">
    <div className="flex min-h-11 shrink-0 items-center gap-2 border-b px-3">
      <div className="relative w-full max-w-sm">
        <Icon icon={Search01Icon} className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground"/>
        <Input
          className="pl-8"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={labels.search}
          aria-label={labels.search}
        />
      </div>
      <span className="ml-auto shrink-0 text-xs tabular-nums text-muted-foreground">{visibleItems.length} / {items.length}</span>
    </div>
    <div className="min-h-0 flex-1 overflow-auto">
      <Table variant="sm" className="table-fixed" style={{ width: `${tableWidth}px`, minWidth: '100%' }}>
        <TableHeader className="sticky top-0 z-10 bg-background">
          <TableRow>{COLUMNS.map((column) => {
            const active = sort?.key === column.key
            const sortLabel = active && sort?.direction === 'desc' ? labels.sortAscending : labels.sortDescending
            return <TableHead
              key={column.key}
              className="relative h-10 whitespace-nowrap p-0"
              style={{ width: `${widths[column.key]}px` }}
            >
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-full w-full justify-start rounded-none px-3 font-medium"
                    aria-label={`${labels[column.key]}. ${sortLabel}`}
                    onClick={() => toggleSort(column.key)}
                  >
                    <span className="truncate">{labels[column.key]}</span>
                    {active
                      ? sort.direction === 'asc'
                        ? <Icon icon={ArrowUp02Icon} className="ml-auto size-3.5 shrink-0"/>
                        : <Icon icon={ArrowDown02Icon} className="ml-auto size-3.5 shrink-0"/>
                      : <Icon icon={ArrowUpDownIcon} className="ml-auto size-3.5 shrink-0 text-muted-foreground"/>}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{sortLabel}</TooltipContent>
              </Tooltip>
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label={`${labels.resizeColumn}: ${labels[column.key]}`}
                className="absolute inset-y-1 right-0 z-20 w-2 cursor-col-resize touch-none select-none before:absolute before:inset-y-0 before:left-1/2 before:w-px before:bg-border hover:before:bg-primary"
                onPointerDown={(event) => startResize(event, column)}
              />
            </TableHead>
          })}</TableRow>
        </TableHeader>
        <TableBody>{visibleItems.length ? visibleItems.map((item) => <TableRow key={item.id}>
          {COLUMNS.map((column) => {
            const value = displayValue(column, item)
            return <TableCell
              key={column.key}
              className={`overflow-hidden whitespace-nowrap px-3 ${column.cellClassName ?? ''}`}
              style={{ width: `${widths[column.key]}px` }}
            >
              <Tooltip>
                <TooltipTrigger asChild>
                  <span
                    className="block truncate"
                    style={column.key === 'itemNumber'
                      ? { paddingLeft: `${Math.max(0, item.structureLevel - 1) * 12}px` }
                      : undefined}
                  >{value || '—'}</span>
                </TooltipTrigger>
                <TooltipContent className="max-w-md break-words">{value || '—'}</TooltipContent>
              </Tooltip>
            </TableCell>
          })}
        </TableRow>) : <TableRow><TableCell colSpan={COLUMNS.length} className="h-40 text-center text-muted-foreground">{labels.empty}</TableCell></TableRow>}</TableBody>
      </Table>
    </div>
  </div>
}

export function filterAndSortItems(items: PbomTableItem[], query: string, sort: SortState | null): PbomTableItem[] {
  const needle = query.trim().toLocaleLowerCase()
  const searched = needle
    ? items.filter((item) => [
        item.itemNumber,
        item.name,
        item.chineseDescription,
        item.material,
        item.sizeOrDimension
      ].some((value) => value.toLocaleLowerCase().includes(needle)))
    : [...items]
  if (!sort) return searched
  const column = COLUMNS.find((candidate) => candidate.key === sort.key) ?? COLUMNS[0]
  return searched
    .map((item, index) => ({ item, index }))
    .sort((left, right) => {
      const compared = compareValues(column.value(left.item), column.value(right.item))
      return compared === 0 ? left.index - right.index : sort.direction === 'asc' ? compared : -compared
    })
    .map(({ item }) => item)
}

function displayValue(column: ColumnDefinition, item: PbomTableItem): string {
  const value = column.value(item)
  return typeof value === 'number' ? String(value) : value
}

function compareValues(left: string | number, right: string | number): number {
  if (typeof left === 'number' && typeof right === 'number') return left - right
  return String(left).localeCompare(String(right), undefined, { numeric: true, sensitivity: 'base' })
}
