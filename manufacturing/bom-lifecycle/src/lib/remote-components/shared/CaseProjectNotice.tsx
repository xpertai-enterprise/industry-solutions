import * as React from 'react'
import type { CaseProjectSelection } from '../../domain/case-project'

export function CaseProjectNotice({ selection }: { selection?: CaseProjectSelection }) {
  if (!selection || !['unlinked', 'pending'].includes(selection.status)) return null
  return <p role="status" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
    {selection.status === 'pending' ? 'Case 的项目关联尚未完成，请重新选择该 Case 以重试。' : `当前项目${selection.projectName ? `「${selection.projectName}」` : ''}尚未关联 Case。选择未关联的历史 Case 可建立关联；新建 Case 会创建独立项目。选择已关联的 Case 将切换到它的项目。`}
  </p>
}
