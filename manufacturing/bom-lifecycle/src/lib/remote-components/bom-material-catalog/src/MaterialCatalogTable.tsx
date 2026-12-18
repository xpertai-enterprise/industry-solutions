import * as React from 'react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@xpert-ai/plugin-shadcn-ui'
import { CATALOG_REMARK_FEATURE_KEY } from '../../../domain/material-catalog'
import { numberValue, objectArray, remoteBridge, stringValue, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'
import { catalogText, type Locale } from './i18n'

function Remarks({ features, locale }: { features: JsonObject[]; locale: Locale }) {
  const [expanded, setExpanded] = React.useState(false)
  const t = (key: string) => catalogText(locale, key)
  const feature = features.find(f => f['key'] === CATALOG_REMARK_FEATURE_KEY)
  const remark = stringValue(feature?.['value'])
  React.useEffect(() => remoteBridge.resize(), [expanded])
  if (!remark.trim()) return <span className="text-muted-foreground">—</span>
  return <div className="w-64 max-w-full" data-testid="material-remark">
    <p className={`whitespace-pre-wrap text-sm [overflow-wrap:anywhere] ${expanded ? '' : 'line-clamp-2'}`}>{remark}</p>
    <button type="button" className="mt-1 rounded text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{t(expanded ? 'collapseRemark' : 'expandRemark')}</button>
    {expanded && <p className="mt-1 text-xs text-muted-foreground">{t('remarkSource')} · {t('row')} {numberValue(feature?.['row'])}</p>}
  </div>
}

export function MaterialCatalogTable({ items, locale }: { items: JsonObject[]; locale: Locale }) {
  const t = (key: string) => catalogText(locale, key)
  return <Table>
    <TableHeader><TableRow>{['materialNo', 'version', 'materialName', 'remarks', 'plant', 'category', 'unit', 'status', 'parameters'].map(key => <TableHead key={key}>{t(key)}</TableHead>)}</TableRow></TableHeader>
    <TableBody>{items.map(item => {
      const allFeatures = objectArray(item['features'])
      // The original remark stays in the data contract; its text and source have their own column.
      const features = allFeatures.filter(f => f['key'] !== CATALOG_REMARK_FEATURE_KEY || typeof f['value'] !== 'string')
      return <TableRow key={stringValue(item['id'])} className="align-top">
        <TableCell className="whitespace-nowrap font-mono text-xs">{stringValue(item['materialNo'])}</TableCell>
        <TableCell>{stringValue(item['version'])}</TableCell>
        <TableCell className="min-w-40 max-w-72 whitespace-normal [overflow-wrap:anywhere]">{stringValue(item['name'])}</TableCell>
        <TableCell><Remarks features={allFeatures} locale={locale}/></TableCell>
        <TableCell>{stringValue(item['plant'])}</TableCell>
        <TableCell>{stringValue(item['materialClass'])}</TableCell>
        <TableCell>{stringValue(item['unit'])}</TableCell>
        <TableCell>{t(stringValue(item['status']))}</TableCell>
        <TableCell>{features.length ? <details onToggle={() => remoteBridge.resize()}>
          <summary className="cursor-pointer whitespace-nowrap">{features.length} · {t('parameters')}</summary>
          <ul className="mt-2 max-w-80 space-y-1 whitespace-normal text-xs [overflow-wrap:anywhere]">{features.map(f => <li key={stringValue(f['key'])}>
            {f['key'] === CATALOG_REMARK_FEATURE_KEY ? t('remarks') : stringValue(f['key'])} = {f['value'] === null ? t('unknown') : JSON.stringify(f['value'])} {stringValue(f['unit'])} · {t('row')} {numberValue(f['row'])}
          </li>)}</ul>
        </details> : <span className="text-muted-foreground">—</span>}</TableCell>
      </TableRow>
    })}</TableBody>
  </Table>
}
