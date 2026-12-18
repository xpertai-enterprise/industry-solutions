import { Injectable } from '@nestjs/common'
import type { CaseMasterDataContextEntity } from '../../infrastructure/entities'
import {
  buildTechnicalNoticeInterpretationContract,
  hashTechnicalNoticeValue,
  type TechnicalNoticeInterpretationContract
} from '../../domain/technical-notice-interpretation'
import type { JsonValue } from '../../domain/types'

@Injectable()
export class TechnicalNoticeInterpretationContractBuilder {
  /** Projects the exact frozen Case master-data snapshot into an immutable interpretation contract. */
  build(context: CaseMasterDataContextEntity): {
    contract: TechnicalNoticeInterpretationContract
    contentHash: string
  } {
    const superBom = context.snapshot['superBom']
    const model = superBom && typeof superBom === 'object' && !Array.isArray(superBom)
      ? superBom['model']
      : undefined
    const contract = buildTechnicalNoticeInterpretationContract({
      familyKey: context.superBomFamilyCode,
      versionId: context.superBomVersionId,
      version: context.superBomVersion,
      contentHash: context.superBomContentHash,
      model
    })
    return {
      contract,
      contentHash: hashTechnicalNoticeValue(contract as unknown as JsonValue)
    }
  }
}
