import * as React from 'react'
import { Cancel01Icon, Delete02Icon, HelpCircleIcon, Settings02Icon } from '@hugeicons/core-free-icons'
import {
  Icon,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Button,
  Checkbox,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@xpert-ai/plugin-shadcn-ui'
import { objectArray, objectValue, stringValue, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'
import { requirementCategoryLabel } from '../../../domain/super-bom-labels'
import { superBomModelSchema } from '../../../domain/super-bom-model'
import { EditorField, fields, resolvedFeatures, stableModel } from './model-editor'
import { replaceAssignments, featureOwnerTargets, ownerTargetId, type FeatureTreeRow } from './feature-workspace-model'
import { FeatureBindingEditor } from './feature-binding-editor'
import { DrawingRuleEditor } from './drawing-rule-editor'
import { FeatureSourceInspector } from './feature-source-inspector'
import { FeatureOptionsEditor } from './feature-options-editor'
import { ownerLabel } from './model-labels'
import type { TreeI18n } from './tree-i18n'
import { FeatureUsageDetails } from './feature-usage-details'
export type InspectorTab = 'definition' | 'extraction' | 'source'
export function FeatureInspector({
  item,
  fresh,
  tab,
  onTab,
  model,
  editable,
  reviewEditable,
  onChange,
  onDirty,
  guard,
  onClose,
  onCategories,
  versionId,
  revision,
  datasets,
  onChanged,
  i18n,
  onEditOrigin,
}: {
  item: FeatureTreeRow
  fresh?: boolean
  tab: InspectorTab
  onTab: (tab: InspectorTab) => void
  model: JsonObject
  editable: boolean
  reviewEditable: boolean
  onChange: (model: JsonObject) => void
  onDirty: (dirty: boolean) => void
  guard: (action:()=>void)=>void
  onClose: () => void
  onCategories: () => void
  versionId: string
  revision: number
  datasets: JsonObject[]
  onChanged: () => Promise<void>
  i18n: TreeI18n
  onEditOrigin?: () => void
}) {
  const { t } = i18n,
    original = item.feature!.definition,
    originalKey = stringValue(original['key'])
  const initialAssignments = objectArray(model['featureAssignments']).filter((a) => a['definitionRef'] === originalKey)
  const [definition, setDefinition] = React.useState(structuredClone(original)),
    [assignments, setAssignments] = React.useState<JsonObject[]>(
      fresh
        ? [
            {
              key: crypto.randomUUID(),
              definitionRef: originalKey,
              definitionRevision: 1,
              ownerKind: item.target.kind,
              ownerRef: item.target.ref,
              required: false,
              evidenceIds: [],
            },
          ]
        : structuredClone(initialAssignments),
    )
  const [advanced, setAdvanced] = React.useState(false),
    [error, setError] = React.useState(''),
    [remove, setRemove] = React.useState(false),
    [drawingIndex, setDrawingIndex] = React.useState<number>()
  const [invalidOptions, setInvalidOptions] = React.useState(false)
  const baseline = React.useRef(stableModel({ definition: original, assignments: initialAssignments })),
    [applied, setApplied] = React.useState(false)
  const localDirty = invalidOptions || (!applied && Boolean(fresh)) || stableModel({ definition, assignments }) !== baseline.current
  React.useEffect(() => onDirty(localDirty), [localDirty, onDirty])
  const change = (next: JsonObject) => {
    const result = superBomModelSchema.safeParse(next)
    if (!result.success) {
      setError(result.error.issues.map((issue) => issue.message).join('；'))
      return false
    }
    onChange(JSON.parse(JSON.stringify(result.data)))
    setError('')
    return true
  }
  const apply = () => {
    const nextKey = stringValue(definition['key'])
    const nextAssignments = assignments.map((a) => ({ ...a, definitionRef: nextKey, definitionRevision: definition['revision'] }))
    if (
      change({
        ...model,
        featureDefinitions:
          fresh && !applied
            ? [...objectArray(model['featureDefinitions']), definition]
            : objectArray(model['featureDefinitions']).map((d) => (d['key'] === originalKey ? definition : d)),
        featureAssignments: replaceAssignments(objectArray(model['featureAssignments']), originalKey, nextAssignments),
      })
    ) {
      baseline.current = stableModel({ definition, assignments })
      setApplied(true)
      onDirty(false)
    }
  }
  const patch = (key: string, value: JsonObject[string]) => setDefinition({ ...definition, [key]: value })
  const binding = drawingIndex === undefined ? undefined : objectArray(model['featureBindings'])[drawingIndex]
  const related = Boolean(item.feature?.usage || item.feature?.inherited)
  const usages = item.feature?.usages || (item.feature?.usage ? [item.feature.usage] : [])
  const purposes = new Set(usages.flatMap(usage => Array.isArray(usage['purposes']) ? usage['purposes'].map(String) : []))
  const hasConsumers = objectArray(model['featureUsages']).some(usage => initialAssignments.some(a => a['key'] === usage['sourceAssignmentRef']))
  return (
    <aside className="bom-tree-inspector" aria-label={stringValue(definition['name']) || t('addFeature')}>
      <header className="bom-inspector-heading">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">{fresh ? t('addFeature') : stringValue(definition['name'])}</h2>
          <Button variant="ghost" size="icon-sm" aria-label={t('close')} onClick={onClose}>
            <Icon icon={Cancel01Icon} size={18} />
          </Button>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">{item.target.name}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Badge variant="outline">{t(item.feature?.usage ? 'referenced' : item.feature?.inherited ? 'inherited' : 'own')}</Badge>
          {purposes.has('selection') && <Badge variant="secondary">{t('usageSelection')}</Badge>}
          {purposes.has('change_impact') && <Badge variant="secondary">{t('usageChange')}</Badge>}
          <code className="break-all text-xs text-muted-foreground">{originalKey}</code>
        </div>
        {related && <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="min-w-0 break-words text-muted-foreground">{t('featureOrigin', { owner: ownerLabel(item.feature?.assignment || {}, model) })}</span>
          <TooltipProvider><Tooltip><TooltipTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={t('associationHelp')}><Icon icon={HelpCircleIcon} size={15} /></Button>
          </TooltipTrigger><TooltipContent className="max-w-64">{t(item.feature?.usage ? 'referenceHelp' : 'inheritedHelp')}</TooltipContent></Tooltip></TooltipProvider>
          {onEditOrigin && <Button variant="link" size="sm" className="h-auto whitespace-normal px-0 py-1" onClick={onEditOrigin}>{t('editOrigin')}</Button>}
        </div>}
      </header>
      <nav className="bom-inspector-tabs" role="tablist" aria-label={t('title')}>
        {(['definition', 'extraction', 'source'] as const).map((key) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => onTab(key)}>
            {t(key)}
          </button>
        ))}
      </nav>
      <div className="bom-inspector-body" role="tabpanel">
        {editable && hasConsumers && <p className="mb-4 text-sm text-muted-foreground">{t('editOriginHelp')}</p>}
        {error && (
          <p role="alert" className="mb-4 break-words text-sm text-destructive">
            {error}
          </p>
        )}
        {tab === 'definition' && (
          <fieldset disabled={!editable} className="grid min-w-0 gap-5">
            {fields.featureDefinitions
              .filter((f) => ['name', 'valueType', 'unit'].includes(f.key) || (fresh && !applied && f.key === 'key'))
              .map((spec) => (
                <EditorField
                  key={spec.key}
                  spec={spec}
                  value={definition[spec.key]}
                  hint="—"
                  onChange={(value) => patch(spec.key, value)}
                />
              ))}
            <FeatureOptionsEditor onInvalidChange={setInvalidOptions} definition={definition} onChange={value => patch('options', value)} i18n={i18n}/>
            <label className="grid gap-2 text-sm font-medium">
              {t('category')}
              <Select
                value={stringValue(definition['requirementCategoryCode'])}
                onValueChange={(value) => setDefinition({ ...definition, requirementCategoryCode: value, categoryKey: value })}
              >
                <SelectTrigger>
                  <SelectValue placeholder={t('noCategories')} />
                </SelectTrigger>
                <SelectContent>
                  {objectArray(model['requirementCategories']).map((c) => (
                    <SelectItem key={stringValue(c['code'])} value={stringValue(c['code'])}>
                      {requirementCategoryLabel(stringValue(c['code']),stringValue(c['name']))}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <Button variant="ghost" size="sm" className="justify-start" onClick={onCategories}>
              <Icon icon={Settings02Icon} size={15} />
              {t('manageCategories')}
            </Button>
            <div className="border-t pt-4">
              <div className="mb-2 text-sm font-medium">{t('owner')}</div>
              {!assignments.length&&<Select onValueChange={value=>{const target=featureOwnerTargets(model).find(t=>ownerTargetId(t)===value);if(target)setAssignments([{key:crypto.randomUUID(),definitionRef:originalKey,definitionRevision:definition['revision'],ownerKind:target.kind,ownerRef:target.ref,required:false,evidenceIds:[]}])}}><SelectTrigger aria-label={t('owner')}><SelectValue placeholder={t('owner')}/></SelectTrigger><SelectContent>{featureOwnerTargets(model).map(target=><SelectItem key={ownerTargetId(target)} value={ownerTargetId(target)}>{target.name}</SelectItem>)}</SelectContent></Select>}
              {assignments.map((a, index) => (
                <div key={stringValue(a['key'])} className="mb-3 grid gap-3">
                  <p className="text-sm">{ownerLabel(a, model)}</p>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={a['required'] === true}
                      onCheckedChange={(checked) =>
                        setAssignments(assignments.map((v, i) => (i === index ? { ...v, required: checked === true } : v)))
                      }
                    />
                    {t('required')}
                  </label>
                </div>
              ))}
              <p className="text-xs leading-5 text-muted-foreground">{t('immutable')}</p>
            </div>
            {definition['valueType'] === 'number' && (
              <div className="grid grid-cols-2 gap-3 border-t pt-4">
                {(['minimum', 'maximum'] as const).map((key) => (
                  <label key={key} className="grid gap-2 text-sm">
                    {t(key === 'minimum' ? 'min' : 'max')}
                    <Input
                      type="number"
                      value={String(objectValue(definition['valueDomain'])?.[key] ?? '')}
                      onChange={(event) =>
                        patch('valueDomain', {
                          ...objectValue(definition['valueDomain']),
                          [key]: event.target.value === '' ? undefined : Number(event.target.value),
                        })
                      }
                    />
                  </label>
                ))}
              </div>
            )}
            <details open={advanced} onToggle={(event) => setAdvanced(event.currentTarget.open)} className="border-t pt-4">
              <summary className="cursor-pointer text-sm font-medium">{t('advanced')}</summary>
              <div className="mt-4 grid gap-4">
                {fields.featureDefinitions
                  .filter((f) =>
                    ['description', 'aliases', 'purposes', 'optionValidation', 'position', 'evidenceIds', 'valueDomain'].includes(
                      f.key,
                    ),
                  )
                  .map((spec) => (
                    <EditorField
                      key={spec.key}
                      spec={spec}
                      value={definition[spec.key]}
                      hint="—"
                      onChange={(value) => patch(spec.key, value)}
                    />
                  ))}
                {assignments.map((a, index) => (
                  <div key={index} className="grid gap-3">
                    {fields.featureAssignments
                      .filter((f) =>
                        ['applicability', 'valueConstraint', 'matchPolicy', 'selectionPolicy', 'evidenceIds'].includes(f.key),
                      )
                      .map((spec) => (
                        <EditorField
                          key={spec.key}
                          spec={spec}
                          value={a[spec.key]}
                          hint="—"
                          onChange={(value) =>
                            setAssignments(assignments.map((v, i) => (i === index ? { ...v, [spec.key]: value } : v)))
                          }
                        />
                      ))}
                  </div>
                ))}
              </div>
            </details>
            <details className="border-t pt-4">
              <summary className="cursor-pointer text-sm font-medium">{t('usage')}</summary>
              {objectArray(model['featureUsages'])
                .filter((u) => initialAssignments.some((a) => a['key'] === u['sourceAssignmentRef']))
                .map((u) => (
                  <p key={stringValue(u['key'])} className="mt-3 text-sm">
                    {ownerLabel({ ownerKind: u['targetOwnerKind'], ownerRef: u['targetOwnerRef'] }, model)}
                  </p>
                ))}
            </details>
            {editable && (
              <div className="bom-detail-actions">
                <Button disabled={!localDirty || invalidOptions} onClick={apply}>
                  {t('save')}
                </Button>
                <Button variant="outline" onClick={onClose}>
                  {t('cancel')}
                </Button>
              </div>
            )}
            {editable && !fresh && (
              <Button variant="ghost" className="justify-start text-destructive" onClick={() => setRemove(true)}>
                <Icon icon={Delete02Icon} size={15} />
                {t('remove')}
              </Button>
            )}
          </fieldset>
        )}
        {tab === 'extraction' &&
          (fresh && !applied ? (
            <p className="text-sm text-muted-foreground">{t('definitionFirst')}</p>
          ) : binding ? (
            <DrawingRuleEditor
              binding={binding}
              feature={resolvedFeatures(model).find((f) => f['key'] === binding['featureKey'])}
              versionId={versionId}
              editable={editable && !localDirty}
              onBack={() => setDrawingIndex(undefined)}
              onSave={(next) => {
                if (
                  change({
                    ...model,
                    featureBindings: objectArray(model['featureBindings']).map((b, i) => (i === drawingIndex ? next : b)),
                  })
                )
                  setDrawingIndex(undefined)
              }}
            />
          ) : (
            <FeatureBindingEditor
              model={model}
              featureKeys={assignments.map((a) => stringValue(a['key']))}
              editable={editable && !localDirty}
              onChange={change}
              onOpenDrawingRule={setDrawingIndex}
            />
          ))}
        {tab === 'source' && (
          <>
          <FeatureUsageDetails feature={item.feature!} model={model} i18n={i18n}/>
          <h3 className="mb-3 text-sm font-medium">{t('valueRecords')}</h3>
          <FeatureSourceInspector
            key={originalKey}
            model={model}
            definitionRef={originalKey}
            versionId={versionId}
            revision={revision}
            editable={reviewEditable && !localDirty}
            datasets={datasets}
            onChanged={onChanged}
            onDirty={onDirty}
            guard={guard}
            i18n={i18n}
          />
          </>
        )}
      </div>
      <AlertDialog open={remove} onOpenChange={setRemove}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('confirmDelete')}</AlertDialogTitle>
            <AlertDialogDescription>{t('deleteHelp')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                setRemove(false)
                if (
                  change({
                    ...model,
                    featureDefinitions: objectArray(model['featureDefinitions']).filter((d) => d['key'] !== originalKey),
                    featureAssignments: objectArray(model['featureAssignments']).filter(
                      (a) => a['definitionRef'] !== originalKey,
                    ),
                  })
                )
                  onClose()
              }}
            >
              {t('remove')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </aside>
  )
}
