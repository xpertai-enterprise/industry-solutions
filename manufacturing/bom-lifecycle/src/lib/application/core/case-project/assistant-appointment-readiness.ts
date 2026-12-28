import {
  AssistantTaskRuntimeCapability,
  ProjectAccessRuntimeCapability,
  ProjectPipelineCatalogRuntimeCapability,
  type RuntimeCapabilityRegistry,
} from '@xpert-ai/plugin-sdk'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../../../constants'
import { DomainRuleViolation } from '../../../domain/errors'
import type { LifecycleScope } from '../../../domain/types'
import { BOM_SOP_CONTRIBUTION_KEY } from '../../../sop-pipeline/definition'

interface RoleMeta {
  readonly roleKey: string
  readonly roleLabel: string
  readonly assistantLabel: string
}

const AGENT_ROLE_MAP: Readonly<Record<string, RoleMeta>> = {
  Agent_SalesInquiryCoordinator: {
    roleKey: 'sales_inquiry_coordinator',
    roleLabel: '销售征询助理',
    assistantLabel: '销售征询助手',
  },
  Agent_InquiryEngineer: {
    roleKey: 'inquiry_engineer',
    roleLabel: '技术征询工程师',
    assistantLabel: '技术征询工程助手',
  },
  Agent_BomEngineer: {
    roleKey: 'bom_engineer',
    roleLabel: 'BOM 工程师',
    assistantLabel: 'BOM 工程助手',
  },
  Agent_CommercialEngineer: {
    roleKey: 'commercial_engineer',
    roleLabel: '成本报价工程师',
    assistantLabel: '询报价工程助手',
  },
  Agent_FulfillmentCoordinator: {
    roleKey: 'fulfillment_coordinator',
    roleLabel: '合同履约协调员',
    assistantLabel: '合同履约协同助手',
  },
}

/**
 * Verifies the target governed role assistant holds an active platform
 * `AssistantAppointment` (`岗位任职`) before dispatching a Case/Document Agent
 * run. Without an active appointment, Xpert 3.44.4 disables every managed
 * plugin middleware on the target assistant and leaves only built-in tools
 * (for example `send_notification`).
 */
export async function assertTargetAssistantAppointmentReady(
  capabilities: RuntimeCapabilityRegistry | undefined,
  input: {
    scope: LifecycleScope
    projectId: string
    requesterXpertId: string
    requesterAgentKey: string
    targetAgentKey: string
    targetTemplateKey?: string
  },
): Promise<void> {
  if (
    typeof capabilities?.get !== 'function' ||
    !ProjectPipelineCatalogRuntimeCapability ||
    !ProjectAccessRuntimeCapability ||
    !AssistantTaskRuntimeCapability
  ) {
    return
  }

  const roleMeta = AGENT_ROLE_MAP[input.targetAgentKey]
  if (!roleMeta) return

  const catalogApi = capabilities.get(ProjectPipelineCatalogRuntimeCapability)
  const projectAccessApi = capabilities.get(ProjectAccessRuntimeCapability)
  if (typeof catalogApi?.list !== 'function' || typeof projectAccessApi?.listReadable !== 'function') {
    return
  }

  if (!input.scope.tenantId || !input.scope.organizationId || !input.scope.userId) {
    return
  }

  const taskRuntime = capabilities.get(AssistantTaskRuntimeCapability)
  if (
    input.requesterAgentKey !== input.targetAgentKey &&
    typeof taskRuntime?.listExternalAssistantBindings === 'function'
  ) {
    const bindings = await taskRuntime.listExternalAssistantBindings({
      requesterXpertId: input.requesterXpertId,
      requesterAgentKey: input.requesterAgentKey,
    })
    const matches = bindings.filter(
      (item) =>
        item.status === 'available' &&
        item.primaryAgentKey === input.targetAgentKey &&
        item.templateSource?.pluginName === BOM_LIFECYCLE_PLUGIN_NAME &&
        (!input.targetTemplateKey || item.templateSource.templateKey === input.targetTemplateKey),
    )
    if (matches.length === 0) {
      throw new DomainRuleViolation(
        'assistant_binding_missing',
        `未找到已发布并关联的目标助手「${roleMeta.assistantLabel}」（${input.targetTemplateKey ?? input.targetAgentKey}）。请检查应用安装与助手发布状态。`,
      )
    }
    if (matches.length > 1) {
      throw new DomainRuleViolation(
        'assistant_binding_ambiguous',
        `目标助手「${roleMeta.assistantLabel}」存在多个重复关联实例，请在应用设置中清理冲突绑定。`,
      )
    }
  }

  const actor = {
    tenantId: input.scope.tenantId,
    organizationId: input.scope.organizationId,
    userId: input.scope.userId,
  }
  const project = (
    await projectAccessApi.listReadable({ actor, projectIds: [input.projectId] })
  ).find((item) => item.projectId === input.projectId)
  const memberIds = [...new Set(project?.assistantIds ?? [])]
  if (!project?.canManage || !memberIds.length || memberIds.length > 100) {
    return
  }

  let targetXpertId: string
  if (input.requesterAgentKey === input.targetAgentKey) {
    if (!memberIds.includes(input.requesterXpertId)) return
    targetXpertId = input.requesterXpertId
  } else {
    if (typeof taskRuntime?.getPublishedContext !== 'function') return
    const inspected = await Promise.all(
      memberIds.map(async (id) => {
        try {
          return { id, published: await taskRuntime.getPublishedContext!(id) }
        } catch {
          return null
        }
      }),
    )
    const matching = inspected.filter(
      (item): item is { id: string; published: NonNullable<Awaited<ReturnType<NonNullable<typeof taskRuntime.getPublishedContext>>>> } =>
        Boolean(
          item &&
          item.published.primaryAgentKey === input.targetAgentKey &&
          item.published.templateSource?.pluginName === BOM_LIFECYCLE_PLUGIN_NAME &&
          (!input.targetTemplateKey || item.published.templateSource.templateKey === input.targetTemplateKey),
        ),
    )
    const verified = []
    for (const candidate of matching) {
      if (typeof taskRuntime.assertExternalAssistantBinding === 'function') {
        try {
          await taskRuntime.assertExternalAssistantBinding({
            requesterXpertId: input.requesterXpertId,
            requesterAgentKey: input.requesterAgentKey,
            executorXpertId: candidate.id,
            expectation: {
              pluginName: BOM_LIFECYCLE_PLUGIN_NAME,
              templateKey: input.targetTemplateKey ?? candidate.published.templateSource!.templateKey,
              agentKey: input.targetAgentKey,
            },
          })
        } catch {
          continue
        }
      }
      verified.push(candidate)
    }
    if (verified.length !== 1) return
    targetXpertId = verified[0].id
  }

  const catalog = await catalogApi.list({ projectId: input.projectId, actor }, { protocol: 3 })
  const sopItems = (catalog?.items ?? []).filter((item) => item.contributionKey === BOM_SOP_CONTRIBUTION_KEY)
  if (!catalog?.canManage || !sopItems.length) {
    return
  }

  const hasAppointment = sopItems.some((item) =>
    (item.assistants ?? []).some(
      (assistant) =>
        assistant.id === targetXpertId &&
        assistant.roleKey === roleMeta.roleKey &&
        Boolean(assistant.appointmentId),
    ),
  )
  if (!hasAppointment) {
    throw new DomainRuleViolation(
      'assistant_appointment_required',
      `目标岗位助手「${roleMeta.assistantLabel}」尚未完成「${roleMeta.roleLabel}」（${roleMeta.roleKey}）岗位任职，平台已禁用其 BOM 工具。请先在「插件 → 应用 → BOM 全生命周期 → 设置（岗位任职）」中保存全部岗位助手的任职后再发起任务。`,
    )
  }
}
