import * as React from 'react'
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  ScrollArea,
  Separator
} from '@xpert-ai/shadcn-ui'
import { ConfirmationDialog } from './confirmation-dialog'
import {
  defineRemoteMessages,
  formatRemoteMessage,
  getRemoteMessages,
  type DrawingMaterialLocale
} from './i18n'
import type { RegistryObject, RegistryValue } from './registry-workbench'

interface RegistryExcelImportProps {
  locale: DrawingMaterialLocale
  disabled?: boolean
  onDownloadTemplate: () => Promise<void>
  onPreview: (file: File) => Promise<RegistryObject>
  onApply: (previewId: string, changeSummary: string) => Promise<RegistryObject>
  onApplied: () => Promise<void> | void
  onError: (message: string) => void
}

export function RegistryExcelImport({
  locale,
  disabled,
  onDownloadTemplate,
  onPreview,
  onApply,
  onApplied,
  onError
}: RegistryExcelImportProps): React.ReactElement {
  const text = importText(locale)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const appliedRef = React.useRef(false)
  const [preview, setPreview] = React.useState<RegistryObject>()
  const [previewOpen, setPreviewOpen] = React.useState(false)
  const [confirmOpen, setConfirmOpen] = React.useState(false)
  const [loading, setLoading] = React.useState<'download' | 'preview'>()
  const [changeSummary, setChangeSummary] = React.useState('')

  const selectFile = () => inputRef.current?.click()

  const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    setLoading('preview')
    try {
      const next = await onPreview(file)
      setPreview(next)
      setChangeSummary(formatRemoteMessage(text.changeSummaryDefault, { fileName: file.name }))
      setPreviewOpen(true)
    } catch (error) {
      onError(error instanceof Error ? error.message : text.previewFailed)
    } finally {
      setLoading(undefined)
    }
  }

  const download = async () => {
    setLoading('download')
    try {
      await onDownloadTemplate()
    } catch (error) {
      onError(error instanceof Error ? error.message : text.downloadFailed)
    } finally {
      setLoading(undefined)
    }
  }

  const previewId = readString(preview?.['previewId'])
  const canApply = preview?.['canApply'] === true
  const counts = readObject(preview?.['counts'])
  const categories = readObjectArray(preview?.['categories'])
  const blockingIssues = readObjectArray(preview?.['blockingIssues'])
  const warnings = readObjectArray(preview?.['warnings'])
  const differences = readObjectArray(preview?.['differences'])

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        className="hidden"
        onChange={(event) => void handleFile(event)}
      />
      <Button
        size="sm"
        variant="outline"
        disabled={disabled || Boolean(loading)}
        onClick={() => void download()}
      >
        {loading === 'download' ? text.downloading : text.downloadTemplate}
      </Button>
      <Button size="sm" disabled={disabled || Boolean(loading)} onClick={selectFile}>
        {loading === 'preview' ? text.previewing : text.importExcel}
      </Button>

      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{text.previewTitle}</DialogTitle>
            <DialogDescription>{text.previewDescription}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Summary label={text.categories} value={readNumber(preview?.['categoryCount'])} />
            <Summary label={text.rows} value={readNumber(preview?.['rowCount'])} />
            <Summary label={text.added} value={readNumber(counts?.['attributesAdded'])} />
            <Summary
              label={text.updatedDeprecated}
              value={readNumber(counts?.['attributesUpdated']) + readNumber(counts?.['attributesDeprecated'])}
            />
          </div>
          <Separator />
          <ScrollArea className="max-h-[340px] pr-3">
            <div className="space-y-4">
              {blockingIssues.length > 0 && (
                <IssueList title={text.blockingIssues} items={blockingIssues} tone="error" />
              )}
              {warnings.length > 0 && <IssueList title={text.warnings} items={warnings} tone="warning" />}
              <div>
                <div className="mb-2 text-sm font-medium">{text.categoryChanges}</div>
                <div className="space-y-2">
                  {categories.map((category, index) => {
                    const code = readString(category['categoryCode']) ?? String(index)
                    return (
                      <div key={code} className="flex items-center justify-between rounded-md border px-3 py-2">
                        <div>
                          <div className="font-mono text-sm">{code}</div>
                          <div className="text-xs text-muted-foreground">
                            {readString(category['requestedVersion']) ?? text.autoVersion}
                          </div>
                        </div>
                        <Badge variant={category['existing'] === true ? 'secondary' : 'outline'}>
                          {category['existing'] === true ? text.existingCategory : text.newCategory}
                          {' · '}
                          {readNumber(category['changeCount'])}
                        </Badge>
                      </div>
                    )
                  })}
                </div>
              </div>
              {differences.length > 0 && (
                <div>
                  <div className="mb-2 text-sm font-medium">{text.differenceDetails}</div>
                  <div className="space-y-1 font-mono text-xs text-muted-foreground">
                    {differences.slice(0, 30).map((difference, index) => (
                      <div key={`${readString(difference['categoryCode'])}-${readString(difference['attributeCode'])}-${index}`}>
                        {readString(difference['type'])} · {readString(difference['categoryCode'])}
                        {readString(difference['attributeCode']) ? ` · ${readString(difference['attributeCode'])}` : ''}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </ScrollArea>
          {canApply && (
            <div className="grid gap-1.5">
              <Label htmlFor="registry-excel-change-summary">{text.changeSummary}</Label>
              <Input
                id="registry-excel-change-summary"
                maxLength={500}
                value={changeSummary}
                onChange={(event) => setChangeSummary(event.target.value)}
              />
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPreviewOpen(false)}>
              {text.close}
            </Button>
            {canApply && (
              <Button
                disabled={!previewId || !changeSummary.trim()}
                onClick={() => {
                  setPreviewOpen(false)
                  setConfirmOpen(true)
                }}
              >
                {text.createDrafts}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmationDialog
        open={confirmOpen}
        title={text.confirmTitle}
        description={text.confirmDescription}
        cancelLabel={text.cancel}
        confirmLabel={text.confirm}
        pendingLabel={text.applying}
        confirmDisabled={!previewId || !changeSummary.trim()}
        onOpenChange={(open) => {
          setConfirmOpen(open)
          if (!open && preview && !appliedRef.current) setPreviewOpen(true)
          if (!open) appliedRef.current = false
        }}
        onConfirm={async () => {
          if (!previewId) return
          await onApply(previewId, changeSummary.trim())
          appliedRef.current = true
          setPreview(undefined)
          setPreviewOpen(false)
          await onApplied()
        }}
      >
        <div className="rounded-md border bg-muted/40 px-3 py-2 text-sm">
          <div>{changeSummary}</div>
          <div className="mt-1 text-xs text-muted-foreground">{text.manualPublishReminder}</div>
        </div>
      </ConfirmationDialog>
    </>
  )
}

function Summary({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-md border bg-muted/30 px-3 py-2">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-lg font-semibold tabular-nums">{value}</div>
    </div>
  )
}

function IssueList({
  title,
  items,
  tone
}: {
  title: string
  items: RegistryObject[]
  tone: 'error' | 'warning'
}) {
  return (
    <div>
      <div className={tone === 'error' ? 'mb-2 text-sm font-medium text-destructive' : 'mb-2 text-sm font-medium'}>
        {title}
      </div>
      <div className="space-y-1">
        {items.map((item, index) => (
          <div
            key={`${readString(item['code'])}-${index}`}
            className={tone === 'error'
              ? 'rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive'
              : 'rounded-md border bg-muted/30 px-3 py-2 text-sm'}
          >
            {readString(item['message']) ?? readString(item['code']) ?? '—'}
          </div>
        ))}
      </div>
    </div>
  )
}

function readObject(value: RegistryValue | undefined): RegistryObject | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as RegistryObject : undefined
}

function readObjectArray(value: RegistryValue | undefined): RegistryObject[] {
  return Array.isArray(value) ? value.filter((item): item is RegistryObject => Boolean(readObject(item))) : []
}

function readString(value: RegistryValue | undefined): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function readNumber(value: RegistryValue | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function importText(locale: DrawingMaterialLocale) {
  return getRemoteMessages(REGISTRY_EXCEL_IMPORT_MESSAGES, locale)
}

const REGISTRY_EXCEL_IMPORT_MESSAGES = defineRemoteMessages({
  'en-US': {
    downloadTemplate: 'Download profile template',
    downloading: 'Downloading…',
    importExcel: 'Import profile Excel',
    previewing: 'Previewing…',
    previewTitle: 'Profile Excel import preview',
    previewDescription: 'Preview computes differences without mutation. Confirming creates and validates drafts only.',
    categories: 'Categories',
    rows: 'Rows',
    added: 'Attributes added',
    updatedDeprecated: 'Updated/deprecated',
    blockingIssues: 'Blocking issues',
    warnings: 'Warnings',
    categoryChanges: 'Category changes',
    differenceDetails: 'Difference details (first 30)',
    existingCategory: 'Existing',
    newCategory: 'New',
    autoVersion: 'Automatic version',
    changeSummary: 'Change summary',
    changeSummaryDefault: 'Maintain material profiles from {fileName}',
    close: 'Close',
    createDrafts: 'Create and validate drafts',
    confirmTitle: 'Create Registry drafts?',
    confirmDescription: 'The previewed changes will be written to drafts and validated. No version will be published.',
    manualPublishReminder: 'Manual review and publication remain required in Workbench.',
    cancel: 'Cancel',
    confirm: 'Create drafts',
    applying: 'Creating…',
    previewFailed: 'Profile Excel preview failed',
    downloadFailed: 'Profile template download failed'
  },
  'zh-Hans': {
    downloadTemplate: '下载画像模板',
    downloading: '正在下载…',
    importExcel: '导入画像 Excel',
    previewing: '正在预检…',
    previewTitle: '画像 Excel 导入预检',
    previewDescription: '预检仅计算差异，不会修改画像；确认后只生成并校验草稿。',
    categories: '类别',
    rows: '数据行',
    added: '新增属性',
    updatedDeprecated: '更新/停用',
    blockingIssues: '阻断项',
    warnings: '注意事项',
    categoryChanges: '类别变更',
    differenceDetails: '差异明细（最多显示 30 条）',
    existingCategory: '现有类别',
    newCategory: '新类别',
    autoVersion: '自动生成版本',
    changeSummary: '变更摘要',
    changeSummaryDefault: '从 {fileName} 批量维护物料画像',
    close: '关闭',
    createDrafts: '生成草稿并校验',
    confirmTitle: '确认生成画像草稿？',
    confirmDescription: '系统将按预检结果写入草稿并执行校验，不会发布任何画像版本。',
    manualPublishReminder: '完成后仍需在工作台人工审核和发布。',
    cancel: '取消',
    confirm: '确认生成草稿',
    applying: '正在生成…',
    previewFailed: '画像 Excel 预检失败',
    downloadFailed: '画像模板下载失败'
  }
})
