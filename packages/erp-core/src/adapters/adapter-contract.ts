import type { ErpActor } from '../actor.js'
import type { ErpArtifactNamespace } from '../ids.js'
import type { ErpEntityRef } from '../refs/entity-ref.js'
import type { ErpScope } from '../scope.js'

export type ErpAdapterReadResult<T> = {
  source: ErpEntityRef
  scope: ErpScope
  value: T
}

export interface ErpReadAdapter<T = unknown> {
  readonly ownerPlugin: ErpArtifactNamespace
  canRead(reference: ErpEntityRef, scope: ErpScope): boolean
  read(reference: ErpEntityRef, actor: ErpActor): Promise<ErpAdapterReadResult<T>>
}
