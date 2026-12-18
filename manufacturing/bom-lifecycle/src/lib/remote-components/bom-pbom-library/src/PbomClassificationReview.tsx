import { Button } from '@xpert-ai/plugin-shadcn-ui'
import { objectArray, objectValue, stringValue, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'

export function PbomClassificationReview({ workspace, nodeClasses, editable, onApply }: { workspace?: JsonObject; nodeClasses: Record<string, string>; editable: boolean; onApply: (nodeKey: string, ref: string) => void }) {
  const candidates = objectArray(workspace?.['classCandidates'])
  if (!candidates.length) return null
  const classes = objectArray(workspace?.['objectClasses'])
  return <details className="mx-5 mb-3 rounded-md border border-amber-400/40 p-3 text-sm">
    <summary className="cursor-pointer font-medium">{candidates.length} 个组件分类候选待复核</summary>
    <p className="my-2 text-muted-foreground">先核对组件分类，再保存其特征候选。分类和取值只有保存为新修订后才生效。</p>
    <div className="max-h-60 overflow-auto">{candidates.map(c => {
      const nodeKey = stringValue(c['nodeKey']), ref = stringValue(c['objectClassRef']), e = objectValue(c['evidence'])
      return <div key={stringValue(c['id'])} className="border-t py-2"><div className="flex items-center justify-between gap-2"><span>节点 {nodeKey} → {stringValue(classes.find(x => x['key'] === ref)?.['name']) || ref}</span><Button size="sm" variant="outline" disabled={!editable || nodeClasses[nodeKey] === ref} onClick={() => onApply(nodeKey, ref)}>{nodeClasses[nodeKey] === ref ? '已应用到草稿' : '采用分类到草稿'}</Button></div><blockquote className="mt-1 border-l-2 pl-2">{stringValue(e?.['quote'])}</blockquote><p className="mt-1 text-xs text-muted-foreground">{stringValue(e?.['rationale'])}</p></div>
    })}</div>
  </details>
}
