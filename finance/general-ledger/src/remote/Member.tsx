import { useState } from 'react'
import { Button, Table, TableBody, TableCell, TableRow, TableHead, TableHeader } from '@xpert-ai/shadcn-ui'
import type { MemberRecord } from '../lib/platform/member-record'
import type { WorkbenchLocale } from '../lib/session'
export function Member({ member: m, locale }: { member: MemberRecord | null; locale: WorkbenchLocale }) {
  const [show, set] = useState(false)
  const i = locale === 'zh-CN' ? 0 : 1
  const text = (zh: string, en: string) => (i ? en : zh)
  if (!m)
    return (
      <div role="status" className="p-6 text-sm text-muted-foreground">
        {text('请从本人有权查看的会话卡片打开账簿记录。', 'Open an authorized record from a chat card.')}
      </div>
    )
  return (
    <section className="h-dvh overflow-auto space-y-5 p-5 text-foreground">
      <div className="text-xs text-muted-foreground">Xpert Finance · {text('总账只读核对', 'Read-only ledger')}</div>
      <h1 className="text-xl font-semibold">{m.company}</h1>
      <div className="text-sm">
        {m.book} · {m.period} · CNY
      </div>
      <div className="border-y py-4 text-sm">
        <p className="mb-2 font-semibold">{m.title[i]}</p>
        <p className="text-muted-foreground">
          {text('查询版本', 'At query')} v{m.queried} · {text('当前版本', 'Current')} v{m.version}
        </p>
      </div>
      {!show ? (
        <Button onClick={() => set(true)}>{text('定位当前账簿记录', 'Open current record')}</Button>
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
          {!m.rows.length && <p>{text('无未清记录', 'No outstanding items')}</p>}
          <p className="text-sm text-muted-foreground">
            {text(
              '此处仅显示当前账簿记录。银行实收仍需核对回单。',
              'This is the current ledger record. Verify bank receipts independently.'
            )}
          </p>
        </>
      )}
    </section>
  )
}
