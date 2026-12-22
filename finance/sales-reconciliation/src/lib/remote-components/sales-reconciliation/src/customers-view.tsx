import * as React from 'react'
import { ArrowRight02Icon, Search01Icon } from '@hugeicons/core-free-icons'
import {
  Icon,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@xpert-ai/shadcn-ui'
import type { CustomerSummary, Locale } from './types'
import { money } from './ui-helpers'

export function CustomersView(props: {
  locale: Locale
  customers: CustomerSummary[]
  onOpenCustomerException: (customerCode: string) => void
}) {
  const zh = props.locale === 'zh-Hans'
  const [search, setSearch] = React.useState('')
  const rows = props.customers.filter((row) =>
    !search.trim() || `${row.customerCode} ${row.customerName}`.toLowerCase().includes(search.toLowerCase())
  )
  return (
    <Card>
      <CardHeader className="sr-card-header">
        <div>
          <CardTitle>{zh ? '客户汇总' : 'Customer summary'}</CardTitle>
          <p>{zh ? '按客户聚合 SAP、金税及差异金额' : 'SAP, Golden Tax and differences by customer'}</p>
        </div>
        <div className="sr-search"><Icon icon={Search01Icon} /><Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={zh ? '搜索客户' : 'Search customer'} /></div>
      </CardHeader>
      <CardContent className="sr-table-scroll">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{zh ? '客户' : 'Customer'}</TableHead>
              <TableHead className="sr-number">{zh ? '发票数' : 'Invoices'}</TableHead>
              <TableHead className="sr-number">SAP {zh ? '价税合计' : 'gross'}</TableHead>
              <TableHead className="sr-number">{zh ? '金税价税合计' : 'Golden gross'}</TableHead>
              <TableHead className="sr-number">{zh ? '价税差异' : 'Gross diff'}</TableHead>
              <TableHead className="sr-number">{zh ? '税额差异' : 'Tax diff'}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.customerCode}>
                <TableCell><strong>{row.customerName || '—'}</strong><small>{row.customerCode}</small></TableCell>
                <TableCell className="sr-number">{row.invoiceCount}</TableCell>
                <TableCell className="sr-number">{money(row.sapGross, props.locale)}</TableCell>
                <TableCell className="sr-number">{money(row.goldenGross, props.locale)}</TableCell>
                <TableCell className={`sr-number ${Math.abs(row.grossDifference) > 0.01 ? 'sr-difference' : ''}`}>{money(row.grossDifference, props.locale)}</TableCell>
                <TableCell className={`sr-number ${Math.abs(row.taxDifference) > 0.01 ? 'sr-difference' : ''}`}>{money(row.taxDifference, props.locale)}</TableCell>
                <TableCell><Button variant="ghost" size="sm" disabled={Math.abs(row.grossDifference) <= 0.01 && Math.abs(row.taxDifference) <= 0.01} onClick={() => props.onOpenCustomerException(row.customerCode)}>{zh ? '查看异常' : 'Open cases'}<Icon icon={ArrowRight02Icon} /></Button></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}
