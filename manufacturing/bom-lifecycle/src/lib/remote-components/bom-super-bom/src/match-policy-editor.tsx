import * as React from 'react'
import { Checkbox, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@xpert-ai/plugin-shadcn-ui'
import { superBomMatchPolicySchema } from '../../../domain/super-bom-characteristics'
import type { JsonValue } from '../../bom-lifecycle-flow/src/bridge'

export function MatchPolicyEditor({ value, onChange }: { value: JsonValue | undefined; onChange: (value: JsonValue) => void }) {
  const id = React.useId()
  const policy = superBomMatchPolicySchema.parse(value ?? {})
  const set = (key: keyof typeof policy, next: string | number | boolean) => onChange({ ...policy, [key]: next })
  return <fieldset className="grid min-w-0 gap-3 rounded-lg border p-3 md:col-span-2">
    <legend className="px-1 text-sm font-medium">参考 BOM 匹配策略</legend>
    <div className="flex items-start gap-2"><Checkbox id={`${id}-required`} checked={policy.requiredForMatch} onCheckedChange={checked => set('requiredForMatch', checked === true)}/><div className="grid gap-1"><Label htmlFor={`${id}-required`}>必须匹配，不允许采用不符合此项的参考 BOM</Label><p className="text-xs text-muted-foreground">不一致时阻止采用，缺值或无法比较时先核实。未勾选的差异可进入变更评估，仍需人工审核。</p></div></div>
    <div className="grid min-w-0 gap-3 sm:grid-cols-2">
      <div className="grid gap-1.5"><Label htmlFor={`${id}-priority`}>业务优先级</Label><Select value={policy.priority ?? 'standard'} onValueChange={next => set('priority', next)}><SelectTrigger id={`${id}-priority`}><SelectValue/></SelectTrigger><SelectContent><SelectItem value="core">核心规格</SelectItem><SelectItem value="standard">一般特征</SelectItem></SelectContent></Select></div>
      <div className="grid gap-1.5"><Label htmlFor={`${id}-mode`}>比较方式</Label><Select value={policy.mode} onValueChange={next => set('mode', next)}><SelectTrigger id={`${id}-mode`}><SelectValue/></SelectTrigger><SelectContent><SelectItem value="exact">精确匹配</SelectItem><SelectItem value="set_contains">集合包含</SelectItem><SelectItem value="numeric_range">数值范围</SelectItem><SelectItem value="semantic">文本相似度</SelectItem></SelectContent></Select></div>
      <div className="grid gap-1.5"><Label htmlFor={`${id}-weight`}>匹配权重</Label><Input id={`${id}-weight`} type="number" min="0.01" step="any" value={policy.weight} onChange={event => { const weight = Number(event.target.value); if (Number.isFinite(weight) && weight > 0) set('weight', weight) }}/></div>
      <div className="grid gap-1.5"><Label htmlFor={`${id}-missing`}>一般特征缺值处理</Label><Select value={policy.missingPolicy} onValueChange={next => set('missingPolicy', next)}><SelectTrigger id={`${id}-missing`}><SelectValue/></SelectTrigger><SelectContent><SelectItem value="block">先核实，再采用</SelectItem><SelectItem value="warn">提示并带入变更审核</SelectItem><SelectItem value="ignore">不阻止采用，保留未知状态</SelectItem></SelectContent></Select></div>
    </div>
    <p className="text-xs leading-5 text-muted-foreground">先满足必需约束，再优先比较核心规格，随后比较结构与整体符合度。核心规格缺值或单位不明时须先核实；辅助字段齐全不能抵消核心规格不符。保存并发布模型后，需重新绑定产品模型和重新匹配才会应用新策略。</p>
  </fieldset>
}
