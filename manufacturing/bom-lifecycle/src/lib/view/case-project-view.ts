import type { XpertExtensionViewManifest } from '@xpert-ai/contracts'
import { OPEN_CASE_PROJECT_ACTION } from '../domain/case-project'

export const caseProjectActionManifest: NonNullable<XpertExtensionViewManifest['actions']>[number] = {
  key: OPEN_CASE_PROJECT_ACTION, label: { en_US: 'Open Case Project', zh_Hans: '打开 Case 项目' }, actionType: 'invoke', placement: 'toolbar'
}
