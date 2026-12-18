import * as React from 'react'
import { ArrowLeft01Icon, ArrowRight01Icon, FileTextIcon } from '@hugeicons/core-free-icons'
import { Icon, Badge, Button, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@xpert-ai/plugin-shadcn-ui'
import {
  objectArray,
  objectValue,
  numberValue,
  stringValue,
  remoteBridge,
  type JsonObject,
} from '../../bom-lifecycle-flow/src/bridge'
import { DescriptionReviewEditor } from './description-review-editor'
import type { TreeI18n } from './tree-i18n'

export function FeatureSourceInspector({
  model,
  definitionRef,
  versionId,
  revision,
  editable,
  datasets,
  onChanged,
  onDirty,
  guard,
  i18n,
}: {
  model: JsonObject
  definitionRef: string
  versionId: string
  revision: number
  editable: boolean
  datasets: JsonObject[]
  onDirty: (dirty:boolean)=>void
  guard: (action:()=>void)=>void
  onChanged: () => Promise<void>
  i18n: TreeI18n
}) {
  const { t } = i18n
  const [datasetId, setDatasetId] = React.useState(stringValue(datasets[0]?.['id']))
  const [kind, setKind] = React.useState('value'),
    [page, setPage] = React.useState(1),
    [row, setRow] = React.useState<JsonObject>(),
    [total, setTotal] = React.useState(0),
    [loading, setLoading] = React.useState(false),
    [error, setError] = React.useState(''),
    [review, setReview] = React.useState<JsonObject>(),
    [record, setRecord] = React.useState<JsonObject>()
  React.useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    setRow(undefined)
    setRecord(undefined)
    setReview(undefined)
    if (!datasetId) {
      setLoading(false)
      return
    }
    void remoteBridge
      .requestData({
        parameters: { table: 'source', versionId, datasetId, kind, definitionRef, page: String(page), pageSize: '1' },
      })
      .then(async (data) => {
        if (!active) return
        const item = objectArray(data['items'])[0]
        setRow(item)
        setTotal(numberValue(data['total']))
        if (!item && kind === 'value' && page === 1) {
          setKind('atomic_value')
          return
        }
        const key =
          stringValue(item?.['sourceRecordId']) ||
          (Array.isArray(item?.['evidenceRefs']) ? stringValue(item['evidenceRefs'][0]) : '')
        if (key) {
          const source = await remoteBridge.requestData({
            parameters: { table: 'source', versionId, datasetId, kind: 'record', key, pageSize: '1' },
          })
          if (active) setRecord(objectArray(source['items'])[0])
        }
      })
      .catch((cause) => active && setError(String(cause)))
      .finally(() => active && setLoading(false))
    return () => {
      active = false
    }
  }, [versionId, datasetId, kind, definitionRef, page, revision])
  const openReview = async () => {
    setError('')
    setLoading(true)
    try {
      const result = await remoteBridge.requestData({
        parameters: {
          table: 'source',
          versionId,
          datasetId,
          kind: 'description',
          key: stringValue(row?.['descriptionKey']),
          definitionRef,
          pageSize: '1',
        },
      })
      setReview(objectArray(result['items'])[0])
    } catch (cause) {
      setError(String(cause))
    } finally {
      setLoading(false)
    }
  }
  if (review)
    return (
      <div className="grid gap-4">
        <Button variant="ghost" className="justify-start" onClick={() => guard(()=>{setReview(undefined);onDirty(false)})}>
          <Icon icon={ArrowLeft01Icon} size={16} />
          {t('return')}
        </Button>
        <DescriptionReviewEditor
          row={review}
          model={model}
          versionId={versionId}
          datasetId={datasetId}
          revision={revision}
          editable={editable}
          onChanged={onChanged}
          onDirty={onDirty}
        />
      </div>
    )
  const dataset = datasets.find((d) => d['id'] === datasetId),
    status = stringValue(row?.['valueState']),
    stateKey = status === 'observed' || status === 'derived' || status === 'confirmed' || status === 'missing' ? status : 'unset'
  return (
    <div className="grid gap-5" aria-busy={loading}>
      {datasets.length > 1 && (
        <Select
          value={datasetId}
          onValueChange={(value) => {
            guard(()=>{setDatasetId(value);setPage(1);onDirty(false)})
          }}
        >
          <SelectTrigger aria-label={t('source')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {datasets.map((d) => (
              <SelectItem key={stringValue(d['id'])} value={stringValue(d['id'])}>
                {stringValue(d['sourceFileName'])}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <label className="grid gap-2 text-sm">
        {t('sourceType')}
        <Select
          value={kind}
          onValueChange={(value) => {
            guard(()=>{setKind(value);setPage(1);onDirty(false)})
          }}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="value">{t('actual')}</SelectItem>
            <SelectItem value="atomic_value">{t('candidates')}</SelectItem>
            <SelectItem value="description">{t('descriptions')}</SelectItem>
          </SelectContent>
        </Select>
      </label>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {loading ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t('loading')}
        </p>
      ) : !row ? (
        <p className="py-8 text-sm text-muted-foreground">{t('noSources')}</p>
      ) : (
        <>
          <div className="flex items-start gap-3 border-b pb-4">
            <Icon icon={FileTextIcon} className="mt-1 size-5 shrink-0 text-muted-foreground" />
            <div className="min-w-0">
              <strong className="block break-words text-sm">{stringValue(dataset?.['sourceFileName'])}</strong>
              <p className="mt-1 break-all text-xs text-muted-foreground">
                {stringValue(row['sourceFieldKey']) || stringValue(row['definitionRef'])}
              </p>
            </div>
          </div>
          {kind === 'description' ? (
            <DescriptionReviewEditor
              key={stringValue(row['key'])}
              row={row}
              model={model}
              versionId={versionId}
              datasetId={datasetId}
              revision={revision}
              editable={editable}
              onChanged={onChanged}
          onDirty={onDirty}
            />
          ) : (
            <>
              <dl className="grid gap-4 text-sm">
                <div>
                  <dt className="text-xs text-muted-foreground">{t('context')}</dt>
                  <dd className="mt-1 break-all">
                    {stringValue(row['ownerRef'])}
                    <span className="mt-1 block text-xs text-muted-foreground">{stringValue(row['contextId'])}</span>
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">{t('raw')}</dt>
                  <dd className="mt-2 whitespace-pre-wrap break-words rounded-md bg-muted/50 p-4 leading-6">
                    {String(objectValue(record?.['values'])?.[stringValue(row['sourceFieldKey'])] ?? row['rawValue'] ?? '—')}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <dt className="text-xs text-muted-foreground">{t('value')}</dt>
                    <dd className="mt-1 text-xl font-semibold">
                      {row['value'] === null ? '—' : String(row['value'] ?? '—')}{' '}
                      <span className="text-sm font-normal">{stringValue(row['unit'])}</span>
                    </dd>
                  </div>
                  <Badge variant="outline">{t(stateKey)}</Badge>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">{t('locator')}</dt>
                  <dd className="mt-1 break-all text-xs leading-5">
                    {Array.isArray(record?.['lineNumbers']) ? t('sourceLines',{lines:record['lineNumbers'].join(' / ')}) : stringValue(row['occurrenceNodeKey']) || stringValue(row['sourceRecordId']) || stringValue(row['key'])}
                  </dd>
                </div>
              </dl>
              {record && (
                <details className="text-sm">
                  <summary className="cursor-pointer">{t('evidence')}</summary>
                  <pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-3 text-xs">
                    {JSON.stringify(record, null, 2)}
                  </pre>
                </details>
              )}
              <p className="text-xs leading-5 text-muted-foreground">{t('sourceHint')}</p>
              {row['descriptionKey'] && (
                <Button variant="outline" disabled={loading} onClick={() => void openReview()}>
                  {t('review')}
                </Button>
              )}
            </>
          )}
          {!editable && <p className="text-xs text-muted-foreground">{t('localOnly')}</p>}
          <div className="flex items-center justify-between border-t pt-4">
            <Button
              variant="outline"
              size="icon-sm"
              aria-label={t('prev')}
              disabled={page <= 1 || loading}
              onClick={() => guard(()=>{setPage(page-1);onDirty(false)})}
            >
              <Icon icon={ArrowLeft01Icon} size={16} />
            </Button>
            <span className="text-xs text-muted-foreground">{t('page', { page, pages: Math.max(1, total), count: total })}</span>
            <Button
              variant="outline"
              size="icon-sm"
              aria-label={t('next')}
              disabled={page >= total || loading}
              onClick={() => guard(()=>{setPage(page+1);onDirty(false)})}
            >
              <Icon icon={ArrowRight01Icon} size={16} />
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
