import * as React from 'react'
import {
  ExternalLinkIcon,
  PencilLineIcon,
  SparklesIcon,
  TagsIcon,
  UserRoundCheckIcon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  Badge,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  ScrollArea,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea
} from '@xpert-ai/shadcn-ui'
import { defineRemoteMessages, getRemoteMessages, type DrawingMaterialLocale } from './i18n'

type ClassificationPrimitive = string | number | boolean | null
export type ClassificationValue = ClassificationPrimitive | ClassificationObject | ClassificationValue[]
export interface ClassificationObject {
  [key: string]: ClassificationValue | undefined
}

export interface DrawingClassificationSnapshot {
  categoryCode?: string
  categoryName?: string
  registryVersion?: string
  source?: 'agent' | 'human'
  confidence?: number
  secondCandidateConfidence?: number
  candidates: Array<{ categoryCode: string; categoryName?: string; confidence: number }>
  evidenceText?: string
  evidenceLocator?: ClassificationObject
  correctionComment?: string
}

interface DrawingCategoryOption {
  code: string
  name: string
  activeVersion?: string
}

interface DrawingClassificationReviewProps {
  locale: DrawingMaterialLocale
  ready: boolean
  task?: ClassificationObject
  busy: boolean
  requestData: (query: ClassificationObject) => Promise<ClassificationObject>
  onCorrect: (input: { documentId: string; categoryCode: string; comment: string }) => Promise<void>
  onOpenEvidence: (evidence: ClassificationObject) => void
  onError: (message: string) => void
}

const TEXT = defineRemoteMessages({
  'zh-Hans': {
    category: '图纸分类', pending: '尚未完成分类', details: '更正分类',
    agent: 'AI 分类', human: '人工更正', confidence: '置信度', version: '画像版本',
    current: '当前分类', candidates: '候选分类', evidence: '分类证据', openEvidence: '在原图中查看证据',
    noEvidence: '没有保存可定位的分类证据', correctionReason: '上次更正原因',
    correctTitle: '更正图纸分类并重新提取',
    correctDescription: '系统会创建新的识别运行，锁定人工选择的类别，并按该类别的当前活动画像重新提取全部特性。旧运行保留为已被替代的审计记录。',
    targetCategory: '正确类别', selectCategory: '选择已发布类别', reason: '更正原因',
    reasonPlaceholder: '说明原分类为什么不正确，以及选择新类别的依据（至少 4 个字符）',
    sameCategory: '请选择不同于当前分类的类别；仅需重跑时使用“重新处理”。',
    categoryLoadFailed: '无法加载活动图纸类别', cancel: '取消', submit: '更正并重新提取',
    submitting: '正在创建新运行…', noCategories: '没有可用的活动类别'
  },
  'en-US': {
    category: 'Drawing category', pending: 'Classification pending', details: 'Review & correct',
    agent: 'AI classification', human: 'Human correction', confidence: 'Confidence', version: 'Profile version',
    current: 'Current category', candidates: 'Category candidates', evidence: 'Classification evidence', openEvidence: 'Open evidence in source',
    noEvidence: 'No locatable classification evidence was saved', correctionReason: 'Previous correction reason',
    correctTitle: 'Correct the drawing category and re-extract',
    correctDescription: 'A new extraction run will lock the selected category and rebuild all characteristics with its current active profile. The previous run remains as a superseded audit record.',
    targetCategory: 'Correct category', selectCategory: 'Select a published category', reason: 'Correction reason',
    reasonPlaceholder: 'Explain why the current category is wrong and why the new category applies (at least 4 characters)',
    sameCategory: 'Select a category different from the current one. Use Process Again when only a rerun is needed.',
    categoryLoadFailed: 'Active drawing categories could not be loaded', cancel: 'Cancel', submit: 'Correct and re-extract',
    submitting: 'Creating a new run…', noCategories: 'No active categories are available'
  }
})

export function DrawingClassificationReview(props: DrawingClassificationReviewProps): React.ReactElement {
  const text = getRemoteMessages(TEXT, props.locale)
  const snapshot = readDrawingClassificationSnapshot(props.task)
  const documentId = readString(props.task?.['id']) ?? readString(props.task?.['documentId'])
  const [open, setOpen] = React.useState(false)
  const [categories, setCategories] = React.useState<DrawingCategoryOption[]>([])
  const [categoriesLoading, setCategoriesLoading] = React.useState(false)
  const [selectedCategory, setSelectedCategory] = React.useState('')
  const [comment, setComment] = React.useState('')
  const [submitting, setSubmitting] = React.useState(false)

  React.useEffect(() => {
    if (!open || !props.ready) return
    let active = true
    setCategoriesLoading(true)
    void props.requestData({
      table: 'registry',
      registryResource: 'categories',
      status: 'active',
      page: 1,
      pageSize: 100
    }).then((response) => {
      if (active) setCategories(readDrawingCategoryOptions(response))
    }).catch((reason) => {
      if (active) props.onError(reason instanceof Error ? reason.message : text.categoryLoadFailed)
    }).finally(() => {
      if (active) setCategoriesLoading(false)
    })
    return () => { active = false }
  }, [open, props.onError, props.ready, props.requestData, text.categoryLoadFailed])

  if (!snapshot.categoryCode) {
    return <Badge variant="outline" className="h-5 gap-1 text-[10px] text-muted-foreground"><Icon icon={TagsIcon} aria-hidden="true" className="size-3" />{text.pending}</Badge>
  }

  const selectedIsCurrent = selectedCategory === snapshot.categoryCode
  const correctionDisabled =
    !documentId ||
    !selectedCategory ||
    selectedIsCurrent ||
    comment.trim().length < 4 ||
    props.busy ||
    submitting

  const openEvidence = () => props.onOpenEvidence({
    evidence: [{
      locator: snapshot.evidenceLocator,
      text: snapshot.evidenceText,
      confidence: snapshot.confidence
    }]
  })

  return (
    <>
      <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
        <Badge variant="outline" className="h-5 max-w-[280px] gap-1 px-1.5 font-medium text-foreground">
          <Icon icon={TagsIcon} aria-hidden="true" className="size-3 shrink-0" />
          <span className="truncate">{snapshot.categoryName ?? snapshot.categoryCode}</span>
        </Badge>
        <span className="font-mono">{snapshot.categoryCode}</span>
        {snapshot.registryVersion && <span>{text.version} {snapshot.registryVersion}</span>}
        {snapshot.confidence !== undefined && <span>{text.confidence} {formatConfidence(snapshot.confidence, props.locale)}</span>}
        <span className="inline-flex items-center gap-1">
          {snapshot.source === 'human'
            ? <Icon icon={UserRoundCheckIcon} aria-hidden="true" className="size-3" />
            : <Icon icon={SparklesIcon} aria-hidden="true" className="size-3" />}
          {snapshot.source === 'human' ? text.human : text.agent}
        </span>
        <Button type="button" size="xs" variant="ghost" className="h-5 px-1.5" onClick={() => setOpen(true)}>
          <Icon icon={PencilLineIcon} aria-hidden="true" className="size-3" />{text.details}
        </Button>
      </div>

      <Dialog open={open} onOpenChange={(nextOpen) => {
        if (submitting) return
        setOpen(nextOpen)
        if (nextOpen) {
          setSelectedCategory('')
          setComment('')
        }
      }}>
        <DialogContent className="flex max-h-[86vh] flex-col sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{text.correctTitle}</DialogTitle>
            <DialogDescription>{text.correctDescription}</DialogDescription>
          </DialogHeader>
          <ScrollArea className="min-h-0 flex-1 pr-3">
            <div className="space-y-4 py-1">
              <section className="rounded-lg border border-border bg-muted/25 p-3">
                <div className="text-xs font-medium text-muted-foreground">{text.current}</div>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <span className="font-medium">{snapshot.categoryName ?? snapshot.categoryCode}</span>
                  <Badge variant="outline" className="font-mono text-[10px]">{snapshot.categoryCode}</Badge>
                  {snapshot.registryVersion && <span className="text-xs text-muted-foreground">{snapshot.registryVersion}</span>}
                  {snapshot.confidence !== undefined && <span className="text-xs tabular-nums text-muted-foreground">{formatConfidence(snapshot.confidence, props.locale)}</span>}
                </div>
                {snapshot.correctionComment && (
                  <div className="mt-2 text-xs"><span className="text-muted-foreground">{text.correctionReason}：</span>{snapshot.correctionComment}</div>
                )}
              </section>

              <section>
                <div className="text-xs font-medium text-muted-foreground">{text.candidates}</div>
                <div className="mt-2 space-y-1.5">
                  {snapshot.candidates.length ? snapshot.candidates.slice(0, 5).map((candidate) => (
                    <div key={candidate.categoryCode} className="flex items-center justify-between rounded-md border border-border px-2.5 py-2 text-xs">
                      <div className="min-w-0"><span className="font-medium">{candidate.categoryName ?? candidate.categoryCode}</span><span className="ml-2 font-mono text-muted-foreground">{candidate.categoryCode}</span></div>
                      <span className="shrink-0 tabular-nums">{formatConfidence(candidate.confidence, props.locale)}</span>
                    </div>
                  )) : <div className="text-xs text-muted-foreground">—</div>}
                </div>
              </section>

              <section>
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-medium text-muted-foreground">{text.evidence}</div>
                  <Button type="button" size="xs" variant="outline" disabled={!snapshot.evidenceLocator} onClick={openEvidence}>
                    <Icon icon={ExternalLinkIcon} aria-hidden="true" className="size-3" />{text.openEvidence}
                  </Button>
                </div>
                <div className="mt-2 rounded-md border border-border bg-muted/25 px-3 py-2 text-xs">
                  {snapshot.evidenceText ?? text.noEvidence}
                </div>
              </section>

              <section className="space-y-3 border-t border-border pt-4">
                <div className="space-y-1.5">
                  <Label htmlFor="drawing-correct-category">{text.targetCategory}</Label>
                  <Select value={selectedCategory} onValueChange={setSelectedCategory} disabled={categoriesLoading || props.busy || submitting}>
                    <SelectTrigger id="drawing-correct-category"><SelectValue placeholder={categoriesLoading ? '…' : text.selectCategory} /></SelectTrigger>
                    <SelectContent>
                      {categories.map((category) => (
                        <SelectItem key={category.code} value={category.code}>
                          {category.name} · {category.code}{category.activeVersion ? ` · ${category.activeVersion}` : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {!categoriesLoading && !categories.length && <p className="text-xs text-muted-foreground">{text.noCategories}</p>}
                  {selectedIsCurrent && <p className="text-xs text-destructive">{text.sameCategory}</p>}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="drawing-correction-reason">{text.reason}</Label>
                  <Textarea
                    id="drawing-correction-reason"
                    value={comment}
                    maxLength={1000}
                    placeholder={text.reasonPlaceholder}
                    disabled={props.busy || submitting}
                    onChange={(event) => setComment(event.currentTarget.value)}
                  />
                </div>
              </section>
            </div>
          </ScrollArea>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={submitting}>{text.cancel}</Button>
            </DialogClose>
            <Button
              type="button"
              disabled={correctionDisabled}
              onClick={() => {
                if (!documentId || correctionDisabled) return
                setSubmitting(true)
                void props.onCorrect({ documentId, categoryCode: selectedCategory, comment: comment.trim() })
                  .then(() => setOpen(false))
                  .catch(() => undefined)
                  .finally(() => setSubmitting(false))
              }}
            >
              <Icon icon={PencilLineIcon} aria-hidden="true" className="size-4" />{submitting ? text.submitting : text.submit}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

export function readDrawingClassificationSnapshot(task?: ClassificationObject): DrawingClassificationSnapshot {
  const source = readString(task?.['classificationSource'])
  return {
    categoryCode: readString(task?.['categoryCode']),
    categoryName: readString(task?.['categoryName']),
    registryVersion: readString(task?.['registryVersion']),
    source: source === 'human' ? 'human' : source === 'agent' ? 'agent' : undefined,
    confidence: readNumber(task?.['classificationConfidence']),
    secondCandidateConfidence: readNumber(task?.['secondCandidateConfidence']),
    candidates: readCandidates(task?.['classificationCandidates']),
    evidenceText: readString(task?.['classificationEvidenceText']),
    evidenceLocator: readObject(task?.['classificationEvidenceLocator']),
    correctionComment: readString(task?.['classificationCorrectionComment'])
  }
}

export function readDrawingCategoryOptions(response: ClassificationObject): DrawingCategoryOption[] {
  const envelope = readObject(response['data']) ?? response
  const meta = readObject(envelope['meta'])
  const table = readObject(meta?.['table'])
  const items = Array.isArray(table?.['items'])
    ? table['items']
    : Array.isArray(envelope['items']) ? envelope['items'] : []
  return items.flatMap((item): DrawingCategoryOption[] => {
    const record = readObject(item)
    const code = readString(record?.['code'])
    const name = readString(record?.['name'])
    if (!code || !name) return []
    return [{ code, name, activeVersion: readString(record?.['activeVersion']) }]
  })
}

function readCandidates(value: ClassificationValue | undefined): DrawingClassificationSnapshot['candidates'] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item): DrawingClassificationSnapshot['candidates'] => {
    const candidate = readObject(item)
    const categoryCode = readString(candidate?.['categoryCode'])
    const confidence = readNumber(candidate?.['confidence'])
    if (!categoryCode || confidence === undefined) return []
    return [{ categoryCode, categoryName: readString(candidate?.['categoryName']), confidence }]
  }).sort((left, right) => right.confidence - left.confidence || left.categoryCode.localeCompare(right.categoryCode))
}

function formatConfidence(value: number, locale: DrawingMaterialLocale): string {
  return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(value)
}

function readObject(value: ClassificationValue | undefined): ClassificationObject | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : undefined
}

function readString(value: ClassificationValue | undefined): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function readNumber(value: ClassificationValue | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}
