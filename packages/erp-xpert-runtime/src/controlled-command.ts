import {
  bridgeErpApprovalToControlledCommand,
  type ErpControlledCommand,
  type ErpControlledCommandBridgeInput,
} from '@xpert-ai/erp-core'

/** Side-effect-free runtime reference for the P1 confirmation bridge. */
export class ErpControlledCommandBridge {
  authorize(input: ErpControlledCommandBridgeInput): ErpControlledCommand {
    return bridgeErpApprovalToControlledCommand(input)
  }
}
