import { React, h } from '../vendor'
import type { ReactNode } from 'react'
import * as fmt from '../common/formatters'

const { valueOrDash } = fmt

type Translator = (key: string, values?: unknown) => string
type CellValue = string | number | null | undefined

interface OriginalBomRow {
  id?: string
  structureLevel?: CellValue
  itemNumber?: CellValue
  name?: CellValue
  chineseDescription?: CellValue
  quantity?: CellValue
  unit?: CellValue
  version?: CellValue
  referenceDesignator?: CellValue
}

interface OriginalBomRowEntry {
  row?: OriginalBomRow
  depth?: number
}

interface TechnicalNoticeLine {
  id?: string
  operationType?: string
  originalMaterialNo?: CellValue
  originalMaterialName?: CellValue
  bomSection?: CellValue
}

interface OriginalBomLineGroups {
  linesByRowIndex?: Map<number, TechnicalNoticeLine[]>
  addLines?: TechnicalNoticeLine[]
  unmatchedOriginalLines?: TechnicalNoticeLine[]
}

interface OriginalBomTreeTableProps {
  rows?: OriginalBomRowEntry[]
  lineGroups?: OriginalBomLineGroups
  operationFilter?: string
  t: Translator
  renderLineCard?: (line: TechnicalNoticeLine) => ReactNode
}

export function OriginalBomTreeTable(props: OriginalBomTreeTableProps) {
  const t = props.t
  const rows = props.rows || []
  const lineGroups = props.lineGroups || {}
  const linesByRowIndex = lineGroups.linesByRowIndex || new Map<number, TechnicalNoticeLine[]>()
  const addLines = lineGroups.addLines || []
  const unmatchedOriginalLines = lineGroups.unmatchedOriginalLines || []
  const [expandedRowKeys, setExpandedRowKeys] = React.useState({})
  const visibleRowEntries = rows
    .map((entry, index) => ({ entry, index }))
    .filter(({ index }) => {
      if (!props.operationFilter) {
        return true
      }
      return (linesByRowIndex.get(index) || []).length > 0
    })
  const hasVisibleContent = visibleRowEntries.length > 0 || addLines.length > 0 || unmatchedOriginalLines.length > 0

  function clippedCell(value: CellValue, className: string) {
    const text = valueOrDash(value)
    return (
      <td className={className}>
        <span className="bom-cell-clip" title={String(text)}>
          {text}
        </span>
      </td>
    )
  }

  function toggleExpandedRow(rowKey: string) {
    setExpandedRowKeys((current) =>
      Object.assign({}, current, {
        [rowKey]: !current[rowKey]
      })
    )
  }

  function renderOperationTypeCell(lines: TechnicalNoticeLine[], rowKey: string) {
    const operationTypes = uniqueOperationTypes(lines)
    if (!operationTypes.length) {
      return <span className="bom-muted">-</span>
    }
    const expanded = Boolean(expandedRowKeys[rowKey])
    return (
      <div className="bom-technical-notice-operation-cell">
        <div className="bom-technical-notice-operation-list">
          {operationTypes.map((operationType) => (
            <span key={operationType} className={`bom-operation bom-operation-${operationType}`}>
              {t(`technicalNoticeOperation_${operationType}`)}
            </span>
          ))}
        </div>
        <button
          type="button"
          className="xui-button bom-technical-notice-expand-button"
          onClick={() => toggleExpandedRow(rowKey)}
          aria-expanded={expanded}
        >
          {expanded ? t('collapseDetails') : t('viewDetails')}
        </button>
      </div>
    )
  }

  function renderExpandedChangeLineRow(rowKey: string, matchedLines: TechnicalNoticeLine[]) {
    if (!expandedRowKeys[rowKey] || !matchedLines.length) return null
    return (
      <tr key={`${rowKey}:change-lines`} className="bom-technical-notice-expanded-row">
        <td colSpan={10}>
          <div className="bom-technical-notice-expanded-content">
            {matchedLines.map((line) => (
              <React.Fragment key={line.id || `${rowKey}:line`}>
                {props.renderLineCard && props.renderLineCard(line)}
              </React.Fragment>
            ))}
          </div>
        </td>
      </tr>
    )
  }

  return (
    <div className="xui-table-wrap bom-table-wrap bom-material-table-wrap bom-technical-notice-original-bom-wrap">
      <table className="xui-table bom-table bom-material-table bom-technical-notice-original-bom-table">
        <thead>
          <tr>
            <th className="bom-row-number-cell">{t('rowNumber')}</th>
            <th className="bom-col-operation-type">{t('operationType')}</th>
            <th className="bom-col-level">{t('structureLevel')}</th>
            <th className="bom-col-item-number">{t('itemNumber')}</th>
            <th className="bom-col-name">{t('name')}</th>
            <th className="bom-col-description">{t('chineseDescription')}</th>
            <th className="bom-col-quantity">{t('quantity')}</th>
            <th className="bom-col-unit">{t('unit')}</th>
            <th className="bom-col-version">{t('version')}</th>
            <th className="bom-col-reference">{t('referenceDesignator')}</th>
          </tr>
        </thead>
        <tbody>
          {hasVisibleContent ? (
            [
              visibleRowEntries.map(({ entry, index: rowIndex }) => {
                const row = entry.row || {}
                const matchedLines = linesByRowIndex.get(rowIndex) || []
                const rowKey = row.id || `${row.itemNumber || 'row'}:${rowIndex}`
                return [
                  <tr
                    key={rowKey}
                    className={
                      matchedLines.length
                        ? 'bom-technical-notice-bom-row bom-technical-notice-bom-row-has-change'
                        : 'bom-technical-notice-bom-row'
                    }
                  >
                    <td className="bom-row-number-cell">{rowIndex + 1}</td>
                    <td className="bom-col-operation-type">{renderOperationTypeCell(matchedLines, rowKey)}</td>
                    {clippedCell(row.structureLevel, 'bom-col-level')}
                    <td
                      className="bom-code bom-col-item-number"
                      style={{ paddingLeft: `${12 + (entry.depth || 0) * 18}px` }}
                    >
                      <span className="bom-cell-clip" title={String(valueOrDash(row.itemNumber))}>
                        {valueOrDash(row.itemNumber)}
                      </span>
                    </td>
                    {clippedCell(row.name, 'bom-col-name')}
                    {clippedCell(row.chineseDescription, 'bom-col-description')}
                    {clippedCell(row.quantity, 'bom-col-quantity')}
                    {clippedCell(row.unit, 'bom-col-unit')}
                    {clippedCell(row.version, 'bom-col-version')}
                    {clippedCell(row.referenceDesignator, 'bom-col-reference')}
                  </tr>,
                  renderExpandedChangeLineRow(rowKey, matchedLines)
                ]
              }),
              addLines.length ? (
                <TechnicalNoticeStandaloneLineSection
                  key="technical-notice-add-lines"
                  title={t('technicalNoticeAdditionalLines')}
                  lines={addLines}
                  renderLineCard={props.renderLineCard}
                />
              ) : null,
              unmatchedOriginalLines.length ? (
                <TechnicalNoticeStandaloneLineSection
                  key="technical-notice-unmapped-lines"
                  title={t('technicalNoticeUnmappedOriginalBomLines')}
                  lines={unmatchedOriginalLines}
                  renderLineCard={props.renderLineCard}
                />
              ) : null
            ]
          ) : (
            <tr>
              <td colSpan={10} className="bom-empty-inline">
                {props.operationFilter ? t('technicalNoticeNoFilteredChanges') : t('originalBomNoData')}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}

function TechnicalNoticeStandaloneLineSection(props: {
  title: string
  lines?: TechnicalNoticeLine[]
  renderLineCard?: (line: TechnicalNoticeLine) => ReactNode
}) {
  return (
    <>
      {(props.lines || []).map((line, index) => (
        <tr key={line.id || `${props.title}:${index}`} className="bom-technical-notice-standalone-row">
          <td colSpan={10} className="bom-technical-notice-standalone-cell">
            <div className="bom-technical-notice-standalone-title">{props.title}</div>
            <div className="bom-muted">
              {[
                valueOrDash(line.originalMaterialNo),
                valueOrDash(line.originalMaterialName),
                valueOrDash(line.bomSection)
              ]
                .filter((value) => value !== '-')
                .join(' / ') || '-'}
            </div>
            {props.renderLineCard && props.renderLineCard(line)}
          </td>
        </tr>
      ))}
    </>
  )
}

function uniqueOperationTypes(lines: TechnicalNoticeLine[]) {
  const result: string[] = []
  ;(lines || []).forEach((line) => {
    const operationType = line.operationType || 'replace'
    if (!result.includes(operationType)) {
      result.push(operationType)
    }
  })
  return result
}
