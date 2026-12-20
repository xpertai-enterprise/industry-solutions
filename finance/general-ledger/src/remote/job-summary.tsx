import {useState} from 'react'
import {Button,Table,TableBody,TableCell,TableHead,TableHeader,TableRow} from '@xpert-ai/shadcn-ui'
import {tr} from './shared'
import type {PlatformClient} from './bridge'
import type {FinanceProps} from './view-types'
import type {FinanceProjection} from '../lib/session'

type Props=FinanceProps&{client:PlatformClient;refresh:()=>Promise<void>}
export function JobSummary({period,book,page,client,locale,go,refresh}:Props){
 const t=tr(locale)
 const [busy,setBusy]=useState(false)
 const [message,note]=useState('')
 const fmt=(n:number)=> (n/100).toLocaleString(locale,{minimumFractionDigits:2,maximumFractionDigits:2})
 const projected:FinanceProjection=book
 const current=projected.periods.find(p=>p.id===period.id)
 const totals=current?.snapshot
 const managed=!!period.monthCloseStatus
 const delivered=period.monthCloseStatus?.delivered
 const director=client.assistantRole==='director'
 const canStart=director && (!book.team?.as||book.team.as==='sign')
 const bound=!!book.monthCloseProjectId
 const metrics=totals?[
 [t('收入','Revenue'),fmt(totals.revenue)],[t('利润','Profit'),fmt(totals.profit)],
 [t('货币资金','Cash'),fmt(totals.bank)],[t('现金净变动','Net cash change'),fmt(totals.cashChange)],
 [t('应收账款','Receivables'),fmt(totals.ar)],[t('应付账款','Payables'),fmt(totals.ap)]]:[]
 async function run(){
  if(busy)return
  setBusy(true)
  note('')
  try{
   await client.monthClose(bound?'startMonthClose':'bindCloseProject',book,period.id)
   note(bound?t('已定位本月流程。请到项目任务查看当前节点和真人待办。','Open Project Tasks to check assignments and approvals.'):t('月结项目已启用。请在项目的流水线配置中确认四岗与真人候选。','Project ready. Confirm the four appointments and human candidates in the pipeline.'))
   await refresh()
  }catch(e){note((e instanceof Error?e.message+' · ':'')+t('请刷新并核实项目与办理结果。','Refresh and check the project before retrying.'))}
  finally{setBusy(false)}
 }
 return <div className="grid gap-5 p-4">
  <div className="flex flex-wrap items-center justify-between gap-3">
   <div><h2 className="text-lg font-semibold">{book.company} · {period.id}</h2>
   <p className="mt-1 text-sm text-muted-foreground">{book.name} · {t('已记账口径 · 人民币元','Posted entries · CNY')} · v{book.revision}</p></div>
   <Button variant="outline" size="sm" disabled={busy} onClick={()=>void refresh()}>{t('刷新','Refresh')}</Button>
  </div>
  {!totals?<p>{t('尚未启用，请由会计准备期初并交复核。','Opening balances need preparation and review.')}</p>:<>
  <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">{metrics.map(([label,value])=><div className="min-w-0 rounded-lg bg-muted/60 p-3" key={label}>
   <p className="text-sm text-muted-foreground">{label}</p><div className="mt-2 break-all text-xl font-semibold tabular-nums">{value}</div></div>)}</div>
  {director&&page!=='reports'&&<section className="space-y-4 rounded-xl border p-4">
   <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-semibold">{t('本月结账','Monthly close')}</h3>
   {page==='overview'?<Button onClick={()=>go('close')}>{t('进入结账','Open close')}</Button>:canStart&&!delivered&& (bound||!book.team?.as) && <Button disabled={busy} onClick={()=>void run()}>{busy?t('处理中','Working'):!bound?t('启用月结项目','Enable close project'):managed?t('定位或续办月结','Resume close'):t('启动本月结账','Start close')}</Button>}</div>
   <ol className="grid gap-3 sm:grid-cols-3">{[[t('账期','Period'),period.status==='closed'],[t('三表签发','Statements signed'),period.published],[t('经营简报','Management brief'),delivered]].map(([label,done],i)=><li key={i} className="flex items-center gap-2"><span className={done?'font-semibold text-primary':'text-muted-foreground'}>{done?'✓':i+1}</span>{label}<small className="text-muted-foreground">{done?t('完成','Done'):t('待办','Pending')}</small></li>)}</ol>
   {period.monthCloseStatus?.summary && <p>{period.monthCloseStatus.summary}</p>}
   {!delivered&&<p className="text-sm text-muted-foreground">{bound?t('前往「项目 → 项目任务 → 流水线」核实当前助手的证据、真人签署与整改。','Check work, decisions and corrections in Project Tasks → Pipeline.'):t('由账簿所有者启用长期项目，确认项目成员、岗位及经办人后按月发起。','The book owner must enable the project and confirm membership, appointments and signers.')}</p>}
   {message&&<p role="status">{message}</p>}
  </section>}
  {page==='reports'&&<div className="grid gap-3 lg:grid-cols-3">{[
    [t('资产负债表','Balance sheet'),[t('资产','Assets'),totals.assets],[t('负债','Liabilities'),totals.liabilities],[t('权益','Equity'),totals.equity]],
    [t('利润表','Income statement'),[t('收入','Revenue'),totals.revenue],[t('成本','Costs'),totals.cost],[t('管理费用','Admin expenses'),totals.admin],[t('利润','Profit'),totals.profit]],
    [t('现金流量表','Cash flow'),[t('期初','Opening'),totals.bankOpening],[t('流入','Inflow'),totals.cashIn],[t('流出','Outflow'),totals.cashOut],[t('期末','Closing'),totals.bank]]
   ].map(([title,...rows])=><section className="rounded-lg border p-3" key={String(title)}><h3 className="font-semibold">{title}</h3>
   {rows.map(([label,value])=><p key={String(label)} className="mt-3 flex justify-between gap-2 tabular-nums"><span>{label}</span>{fmt(Number(value))}</p>)}</section>)}</div>}
  {page==='analysis'&&<><h3 className="font-semibold">{t('项目收支','Project results')}</h3><Table><TableHeader><TableRow>
   {[t('项目','Project'),t('收入','Revenue'),t('支出','Expense'),t('利润','Profit')].map(x=><TableHead key={x}>{x}</TableHead>)}
  </TableRow></TableHeader><TableBody>{current?.projects?.map((g,i)=><TableRow key={i}><TableCell>{g.project||t('未分配','Unallocated')}</TableCell><TableCell>{fmt(g.income)}</TableCell><TableCell>{fmt(g.expense)}</TableCell><TableCell>{fmt(g.profit)}</TableCell></TableRow>)}</TableBody></Table></>}
  </>}
 </div>
}
