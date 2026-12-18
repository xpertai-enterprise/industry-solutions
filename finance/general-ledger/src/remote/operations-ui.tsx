import { Input, Label, Table, TableBody, TableHead, TableHeader, TableCell, TableRow } from '@xpert-ai/shadcn-ui'
import type { ReactNode } from 'react'
export function Stats({ data }: { data: [string, ReactNode][] }) {
  return (
    <div className="gl-stats">
      {data.map(([title, val]) => (
        <div key={title}>
          <small>{title}</small>
          <b>{val}</b>
        </div>
      ))}
    </div>
  )
}
export function Field({
  label,
  value,
  set,
  type = 'text',
  hint,
  disabled
}: {
  label: string
  value: string
  set: (v: string) => void
  type?: 'text' | 'date' | 'money' | 'month'
  hint?: string
  disabled?: boolean
}) {
  return (
    <Label className="gl-field">
      {label}
      <Input
        aria-label={label}
        maxLength={160}
        type={type === 'money' ? 'text' : type}
        inputMode={type === 'money' ? 'decimal' : undefined}
        placeholder={hint}
        disabled={disabled}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </Label>
  )
}
export function Grid({ labels, rows, empty }: { labels: string[]; rows: ReactNode[][]; empty: string }) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table className="text-[13px] tabular-nums">
        <TableHeader className="bg-muted/45">
          <TableRow>
            {labels.map((text, i) => (
              <TableHead key={i}>{text}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length ? (
            rows.map((cells, k) => (
              <TableRow key={k}>
                {cells.map((cell, i) => (
                  <TableCell key={i} className="max-w-72 truncate">
                    {cell}
                  </TableCell>
                ))}
              </TableRow>
            ))
          ) : (
            <TableRow>
              <TableCell colSpan={labels.length} className="text-muted-foreground text-center py-7">
                {empty}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  )
}
