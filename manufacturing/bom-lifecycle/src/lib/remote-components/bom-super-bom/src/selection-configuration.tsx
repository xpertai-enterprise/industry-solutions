import * as React from 'react'
import { Input } from '@xpert-ai/plugin-shadcn-ui'
import { objectValue, stringValue, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'
import { ModelSectionEditor } from './model-editor'

export function SelectionConfiguration({ model, editable, onChange, locale }: {
  model: JsonObject; editable: boolean; onChange: (model: JsonObject) => void; locale: string
}) {
  const en = locale.startsWith('en'), scope = objectValue(model['materialCatalog']) ?? {}
  const setScope = (key: string, value: string) => {
    const next = { ...scope, [key]: key === 'evidenceIds' ? value.split(/[,，]/).map(v => v.trim()).filter(Boolean) : value }
    onChange({ ...model, materialCatalog: next })
  }
  return <section className="h-full overflow-auto p-4 md:p-6">
    <h2 className="text-lg font-semibold">{en ? 'Material catalog scope' : '正式物料目录范围'}</h2>
    <p className="my-2 text-sm text-muted-foreground">{en ? 'Use the namespace and plant declared by the published catalog. Component classes and roles come from the target structure. Missing mappings remain unresolved.' : '填写已发布物料目录声明的来源和工厂。类别与角色来自目标结构；未明确映射的要求保留待核实。'}</p>
    <div className="mb-6 grid gap-3 md:grid-cols-3">{[
      ['namespace', en ? 'Source namespace' : '来源命名空间'], ['plant', en ? 'Plant' : '工厂'], ['evidenceIds', en ? 'Evidence references' : '证据引用（逗号分隔）']
    ].map(([key, label]) => <label key={key} className="grid gap-1 text-sm">{label}<Input disabled={!editable} value={key === 'evidenceIds' ? (Array.isArray(scope[key]) ? scope[key].join(', ') : '') : stringValue(scope[key])} onChange={e => setScope(key, e.target.value)}/></label>)}</div>
    <h2 className="mb-2 text-lg font-semibold">{en ? 'Feature to component associations' : '特征与组件关联'}</h2>
    <p className="mb-4 text-sm leading-6 text-muted-foreground">{en ? 'Associations identify the components affected by a requirement under the stated conditions. Executable rules also configure parameter or quantity checks; they do not mean a material has passed selection. Quantities are per parent assembly or per finished product, never multiplied by order quantity.' : '关联说明某项需求在什么条件下影响哪个组件。配置参数映射或数量规则后，才具备可执行的校验规则；这不表示物料已通过选型。数量按每父装配或每套成品计算，不乘订单数量。'}</p>
    <ModelSectionEditor section="featureUsages" model={model} editable={editable} onChange={onChange} locale={locale}/>
  </section>
}
