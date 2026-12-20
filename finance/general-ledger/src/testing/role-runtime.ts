import {
  AppRoleRuntimeCapability,
  DefaultRuntimeCapabilityRegistry,
  type AgentMiddlewareRuntimeApi,
  type AppRoleRuntimeApi
} from '@xpert-ai/plugin-sdk'

export function roleRuntime(resolve?: AppRoleRuntimeApi['resolve']): AgentMiddlewareRuntimeApi {
  const capabilities = new DefaultRuntimeCapabilityRegistry()
  if (resolve) capabilities.register(AppRoleRuntimeCapability, { resolve })
  const unused = (): never => {
    throw new Error('Unexpected model or workflow execution')
  }
  return { capabilities, createModelClient: unused, wrapWorkflowNodeExecution: unused }
}
