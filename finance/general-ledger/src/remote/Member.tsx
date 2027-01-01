import { useState } from 'react'
import { Button, Table, TableBody, TableCell, TableRow, TableHead, TableHeader } from '@xpert-ai/shadcn-ui'
import type { MemberRecord } from '../lib/platform/member-record'
import type { WorkbenchLocale } from '../lib/session'
import { remoteText, translateRemote } from './remote.locale'
export function Member({ member: m, locale }: { member: MemberRecord | null; locale: WorkbenchLocale }) {
  const [show, set] = useState(false)
  const i = locale === 'zh-CN' ? 0 : 1
  const text = (message: readonly [string, string]) => translateRemote(locale, message)
  if (!m)
    return (
      <div role="status" className="p-6 text-sm text-muted-foreground">
        {text(remoteText.app.openAnAuthorizedRecordFromAChatCard)}
      </div>
    )
  return (
    <section className="h-dvh overflow-auto space-y-5 p-5 text-foreground">
      <div className="text-xs text-muted-foreground">Xpert Finance · {text(remoteText.app.readOnlyLedger)}</div>
      <h1 className="text-xl font-semibold">{m.company}</h1>
      <div className="text-sm">
        {m.book} · {m.period} · CNY
      </div>
      <div className="border-y py-4 text-sm">
        <p className="mb-2 font-semibold">{m.title[i]}</p>
        <p className="text-muted-foreground">
          {text(remoteText.app.atQuery)} v{m.queried} · {text(remoteText.app.current)} v{m.version}
        </p>
      </div>
      {!show ? (
        <Button onClick={() => set(true)}>{text(remoteText.app.openCurrentRecord)}</Button>
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                {m.columns.map((c) => (
                  <TableHead key={c[0]}>{c[i]}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {m.rows.map((row, k) => (
                <TableRow key={k}>
                  {row.map((v, j) => (
                    <TableCell className="tabular-nums" key={j}>
                      {v}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {!m.rows.length && <p>{text(remoteText.app.noOutstandingItems)}</p>}
          <p className="text-sm text-muted-foreground">
            {text(remoteText.app.thisIsTheCurrentLedgerRecordVerifyBankReceiptsIndependently)}
          </p>
        </>
      )}
    </section>
  )
}
