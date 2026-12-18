import * as React from 'react'
import type { StudioI18n } from './i18n'
import { issueText } from './plan-review-presentation'

export function BomTreeIssues({ issues, i18n }: { issues: readonly string[]; i18n: StudioI18n }) {
  if (!issues.length) return null
  return <div role="status" className="rounded-md border border-amber-500/30 p-3 text-sm">
    <p className="font-medium">{i18n.localize({ zh_Hans: '当前版本的整体或未定位问题', en_US: 'Version-wide or unlocated issues' })}</p>
    <ul className="mt-1 list-inside list-disc break-words text-muted-foreground">{issues.map(issue => <li key={issue}>{issueText(issue, i18n)}</li>)}</ul>
  </div>
}
