import { useRef, useState } from 'react'
import {
  Icon,
  AlertDialog,
  AlertDialogCancel,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  Button
} from '@xpert-ai/shadcn-ui'
import {
  Add01Icon,
  ArrowRightIcon,
  BankIcon,
  BookOpenCheckIcon,
  Loading03Icon,
  ShieldCheckIcon
} from '@hugeicons/core-free-icons'
import type { Locale } from '../domain/types.js'
import type { PlatformClient } from './bridge'
import { tr } from './shared'

type Failure = { message: string; code: string; check?: Parameters<PlatformClient['inspect']>[0] }

/** One outstanding mutation per mounted account. Never replay an unconfirmed write. */
export function usePlatformWrite(locale: Locale, platform?: PlatformClient) {
  const t = tr(locale)
  const active = useRef(false)
  const blocked = useRef<Failure>()
  const [busy, setBusy] = useState(false)
  const [status, report] = useState('')
  const [failure, show] = useState<Failure>()
  const write = async (request: Parameters<PlatformClient['write']>[0]) => {
    if (!platform || active.current) return
    if (blocked.current) {
      show(blocked.current)
      return
    }
    report('')
    active.current = true
    setBusy(true)
    try {
      const receipt = await platform.write(request)
      if (receipt.ok) return receipt
      if (['unknown', 'stale_version', 'missing'].includes(receipt.code)) blocked.current = receipt
      show(receipt)
    } catch {
      blocked.current = {
        code: 'unknown',
        message: t('未能确认写入结果，请重新读取账簿核对。', 'Write result unconfirmed. Reload and check the book.')
      }
      show(blocked.current)
    } finally {
      active.current = false
      setBusy(false)
    }
    return undefined
  }
  const feedback = busy ? (
    <AlertDialog open>
      <AlertDialogContent className="sm:max-w-sm" onEscapeKeyDown={(e) => e.preventDefault()}>
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <Icon icon={Loading03Icon} className="size-4 animate-spin" />
            {t('正在保存到 Xpert', 'Saving to Xpert')}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t('等待平台确认，请勿重复提交。', 'Waiting for confirmation. Please keep this view open.')}
          </AlertDialogDescription>
        </AlertDialogHeader>
      </AlertDialogContent>
    </AlertDialog>
  ) : failure ? (
    <AlertDialog open onOpenChange={(v) => !v && show(undefined)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {blocked.current
              ? t('请先核对平台账簿', 'Check the stored book')
              : t('未保存本次操作', 'Changes were not saved')}
          </AlertDialogTitle>
          <AlertDialogDescription className="break-words">{failure.message}</AlertDialogDescription>
        </AlertDialogHeader>
        {blocked.current && (
          <p className="text-sm leading-6">
            {t(
              '请先复制需要保留的内容。重新读取将丢弃未保存的输入，不会重复提交。',
              'Copy any unsaved input first. Reloading discards edits without resubmitting.'
            )}
          </p>
        )}
        <AlertDialogFooter>
          {status && (
            <p className="text-sm" role="status">
              {status}
            </p>
          )}
          {failure.check && platform && (
            <Button
              variant="outline"
              onClick={async () => {
                if (!failure.check) return
                const d = await platform.inspect(failure.check)
                if (!d) {
                  report(t('未能读取当前账簿，请检查授权。', 'Cannot read current book. Check access.'))
                  return
                }
                report(
                  [
                    'v' + failure.check.revision + ' → v' + d.revision,
                    d.saved
                      ? t('已保存', 'Saved') +
                        ' v' +
                        d.saved.revision +
                        ' ' +
                        d.saved.command +
                        ' ' +
                        d.saved.numbers.join(', ')
                      : t('未查到本次成功回执，勿自动重试', 'No confirmed receipt. Do not replay.'),
                    ...d.changes.map((c) => c.period + ' ' + c.action)
                  ].join(' · ')
                )
              }}
            >
              {t('核对回执与变更', 'Check receipt and changes')}
            </Button>
          )}
          <AlertDialogCancel>{t('返回核对', 'Go back')}</AlertDialogCancel>
          {blocked.current && (
            <AlertDialogAction onClick={platform?.reload}>{t('重新读取账簿', 'Reload books')}</AlertDialogAction>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  ) : null
  return { write, feedback }
}

export function FirstBook({ locale, add, preset }: { locale: Locale; add: () => void; preset: () => void }) {
  const t = tr(locale)
  return (
    <main className="h-full w-full overflow-auto bg-muted/40">
      <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col justify-center gap-6 px-5 py-8 sm:gap-8 sm:px-9">
        <div className="flex items-center gap-2 text-lg font-medium">
          <Icon icon={BankIcon} className="size-7 rounded-md bg-primary p-1 text-primary-foreground" /> Xpert Finance
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight">
            {t('创建第一个演练账簿', 'Create your first practice book')}
          </h1>
          <p className="text-sm leading-6 text-muted-foreground">
            {t(
              '账簿按当前用户保存在 Xpert，重新进入可继续操作。制单、复核和签发由你模拟不同岗位完成，请仅使用虚构资料。',
              'Xpert saves books for your user so you can return later. You simulate preparation, review and approval. Use fictional data only.'
            )}
          </p>
        </div>
        <section className="space-y-5 rounded-xl border bg-card p-5 shadow-sm sm:p-7">
          <div className="flex flex-wrap items-center gap-2">
            <Icon icon={BookOpenCheckIcon} className="size-5 text-primary" />
            <h2 className="text-base font-semibold">{t('宁松设计有限公司', 'Ningsong Design')}</h2>
            <span className="fn-state">{t('示例账簿', 'Sample book')}</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              [
                '2026-10',
                t('已结账并签发报表', 'Closed with issued statements'),
                t('查看期初与 5 笔业务的账表勾稽。', 'Trace the opening and five transactions into statements.')
              ],
              [
                '2026-11',
                t('已记账，待结账', 'Posted and ready to close'),
                t(
                  '跟进回款、更正和 10 笔业务的月结。',
                  'Explore collections, corrections and closing across ten events.'
                )
              ]
            ].map(([month, title, info]) => (
              <div key={month} className="rounded-lg bg-muted/60 p-4 text-sm leading-6">
                <div className="text-xs tabular-nums text-muted-foreground">{month}</div>
                <h3 className="mt-1 font-medium">{title}</h3>
                <p className="mt-1 text-[13px] text-muted-foreground">{info}</p>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={preset}>
              {t('创建宁松示例账簿', 'Create sample book')}
              <Icon icon={ArrowRightIcon} />
            </Button>
            <Button variant="outline" onClick={add}>
              <Icon icon={Add01Icon} />
              {t('新建账簿', 'New book')}
            </Button>
          </div>
        </section>
        <p className="flex items-start gap-2 text-xs leading-5 text-muted-foreground">
          <Icon icon={ShieldCheckIcon} className="size-4 shrink-0 text-primary" />
          {t(
            '已创建的演练账簿将保留。自建账簿可选导入两期业务原件，从期初开始练习。',
            'Practice books are retained. A new custom book can include two periods of sample evidence for a full exercise.'
          )}
        </p>
      </div>
    </main>
  )
}
