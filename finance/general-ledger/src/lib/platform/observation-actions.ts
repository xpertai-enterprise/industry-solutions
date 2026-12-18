import { resourceCardActionId, type ResourceCardActionDeclaration } from '@xpert-ai/plugin-sdk'
import { PLUGIN } from '../workbench.js'

export const observation = { namespace: 'finance', type: 'observation' }
export const actionProvider = PLUGIN + ':resource-card'
const titles = {
  refresh: { en_US: 'Refresh', zh_Hans: '刷新', zh_Hant: '重新整理' },
  quote: { en_US: 'Quote in chat', zh_Hans: '引用到对话', zh_Hant: '引用至對話' },
  review: { en_US: 'Request review', zh_Hans: '请同事复核', zh_Hant: '請同事複核' },
  confirm: { en_US: 'Send review request', zh_Hans: '确认发送复核请求', zh_Hant: '確認送出複核請求' }
}
export type Operation = keyof typeof titles
const operations: Operation[] = ['refresh', 'quote', 'review', 'confirm']

export function offer(operation: Operation): ResourceCardActionDeclaration {
  const collaboration = operation === 'review' || operation === 'confirm'
  return {
    id: resourceCardActionId(PLUGIN, operation),
    title: titles[operation],
    execution: 'server',
    target: 'resource-card',
    confirmation: operation === 'confirm' ? 'human' : 'none',
    requiredScopes: collaboration ? ['message', 'group'] : ['message']
  }
}

export function observationActions() {
  return operations.map(offer)
}
