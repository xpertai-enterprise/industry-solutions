import {
  AssistantMiddlewareAccessRuntimeCapability,
  AssistantTaskRuntimeCapability,
  ProjectAccessRuntimeCapability,
  ProjectPipelineCatalogRuntimeCapability,
  type RuntimeCapabilityRegistry,
} from '@xpert-ai/plugin-sdk'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../../../constants'
import { BOM_CASE_PROJECT_TYPE } from '../../../project-type'
import {
  DOCUMENT_BOM_ENGINEERING_FEATURE, DOCUMENT_BOM_INTAKE_FEATURE, DOCUMENT_ENGINEERING_MIDDLEWARE, DOCUMENT_INTAKE_MIDDLEWARE
} from '../../../document-bom/runtime/capability-contracts'
import { DomainRuleViolation } from '../../../domain/errors'
import type { LifecycleScope } from '../../../domain/types'
import { BOM_SOP_CONTRIBUTION_KEY } from '../../../sop-pipeline/definition'

interface RoleMeta {
  readonly roleKey: string
  readonly roleLabel: string
  readonly assistantLabel: string
  readonly documentTool?: { provider: string; requiredFeature: string }
}

const AGENT_ROLE_MAP: Readonly<Record<string, RoleMeta>> = {
  Agent_SalesInquiryCoordinator: {
    roleKey: 'sales_inquiry_coordinator',
    roleLabel: '销售征询助理',
    assistantLabel: '销售征询助手',
  },
  Agent_InquiryEngineer: {
    roleKey: 'inquiry_engineer',
    documentTool: { provider: DOCUMENT_INTAKE_MIDDLEWARE, requiredFeature: DOCUMENT_BOM_INTAKE_FEATURE },
    roleLabel: '技术征询工程师',
    assistantLabel: '技术征询工程助手',
  },
  Agent_BomEngineer: {
    roleKey: 'bom_engineer',
    documentTool: { provider: DOCUMENT_ENGINEERING_MIDDLEWARE, requiredFeature: DOCUMENT_BOM_ENGINEERING_FEATURE },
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
 * Installation bindings establish identity, not appointment. Check the exact project and
 * published tool for document runs. Only the managed SOP catalog exposes appointment IDs.
 * The platform remains the live authority for every tool call.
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
    documentTask?: boolean
  },
): Promise<void> {
  if (
    typeof capabilities?.get !== 'function' ||
    !ProjectAccessRuntimeCapability ||
    !AssistantTaskRuntimeCapability
  ) {
    return
  }

  const roleMeta = AGENT_ROLE_MAP[input.targetAgentKey]
  if (!roleMeta) return

  const projectAccessApi = capabilities.get(ProjectAccessRuntimeCapability)
  if (typeof projectAccessApi?.listReadable !== 'function') {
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
  if (!project) return
  const isCase = project.applicationKey === BOM_CASE_PROJECT_TYPE.applicationKey &&
    project.projectTypeKey === BOM_CASE_PROJECT_TYPE.projectTypeKey
  if (!isCase && !project.canManage) return
  const bindingError = () => new DomainRuleViolation('assistant_role_binding_invalid',
    `当前 Case 无法唯一关联本应用的「${roleMeta.roleLabel}」助手。请检查当前实例的岗位绑定、项目助手和发布版本。`)
  let memberIds = [...new Set(project.assistantIds ?? [])]
  if (isCase && project.canManage && typeof projectAccessApi.assertManage === 'function') {
    const managed = await projectAccessApi.assertManage({ actor, projectId: input.projectId, includeApplicationBindings: true })
    const assignedId = managed.applicationBindings?.roles?.[roleMeta.roleKey]
    if (managed.projectId !== input.projectId || !managed.canManage || !assignedId || !memberIds.includes(assignedId)) {
      throw bindingError()
    }
    memberIds = [assignedId]
  }
  // Legacy access records cannot select a role directly. Keep the existing bounded lookup.
  if (memberIds.length > 100) return
  if (!memberIds.length) {
    if (isCase && project.canManage) throw bindingError()
    return
  }

  let targetXpertId: string
  if (input.requesterAgentKey === input.targetAgentKey) {
    if (!memberIds.includes(input.requesterXpertId)) {
      if (isCase) throw bindingError()
      return
    }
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
    if (verified.length !== 1) {
      if (isCase && (project.canManage || verified.length > 1)) throw bindingError()
      return
    }
    targetXpertId = verified[0].id
  }

  if (isCase && input.documentTask && roleMeta.documentTool && AssistantMiddlewareAccessRuntimeCapability) {
    const middleware = capabilities.get(AssistantMiddlewareAccessRuntimeCapability)
    if (typeof middleware?.assertAccess === 'function') {
      try {
        await middleware.assertAccess({
          actor, assistantId: targetXpertId, scope: { type: 'project', projectId: input.projectId }, ...roleMeta.documentTool,
        })
      } catch {
        throw new DomainRuleViolation('assistant_middleware_unavailable',
          `当前项目无法使用「${roleMeta.assistantLabel}」的文档工具。请检查项目授权、当前应用的「${roleMeta.roleLabel}」任职及助手已发布的工具。`)
      }
    }
  }
  if (!project.canManage || !ProjectPipelineCatalogRuntimeCapability) return
  const catalogApi = capabilities.get(ProjectPipelineCatalogRuntimeCapability)
  if (typeof catalogApi?.list !== 'function') return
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
      `目标岗位助手「${roleMeta.assistantLabel}」尚未完成「${roleMeta.roleLabel}」（${roleMeta.roleKey}）岗位任职，平台已禁用其 BOM 工具。请先在「插件 → 应用 → BOM 全生命周期 → 设置（岗位任职）」中核对当前实例的该岗位任职后再发起任务。`,
    )
  }
}
