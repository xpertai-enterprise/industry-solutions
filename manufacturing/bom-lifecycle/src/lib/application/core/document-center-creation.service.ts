import { Injectable } from '@nestjs/common'
import { z } from 'zod/v3'
import { FlowTemplateRegistry } from '../../domain/flow-template.registry'
import { DomainRuleViolation } from '../../domain/errors'
import type { LifecycleScope } from '../../domain/types'
import { CaseMasterDataContextService } from '../nodes/master-data-context/case-master-data-context.service'
import { InquiryLifecycleService } from '../nodes/requirement-baseline/inquiry-lifecycle.service'

export const createDocumentCenterCustomerSchema = z.object({ customerCode: z.string().trim().min(1).max(80) }).strict()
export const createDocumentCenterCaseSchema = z.object({
  caseNo: z.string().trim().min(1).max(80), title: z.string().trim().min(1).max(240),
  customerCode: z.string().trim().min(1).max(80), productFamily: z.string().trim().min(1).max(120).optional(),
  caseType: z.literal('bom'), flowTemplateKey: z.literal('full_lifecycle'),
  idempotencyKey: z.string().trim().min(8).max(128)
}).strict()

@Injectable()
export class DocumentCenterCreationService {
  constructor(
    private readonly inquiry: InquiryLifecycleService,
    private readonly masterData: CaseMasterDataContextService,
    private readonly templates: FlowTemplateRegistry
  ) {}

  async options(scope: LifecycleScope) {
    const versions = await this.masterData.listPublishedOptions(scope)
    return {
      productFamilies: versions.map((item) => ({ value: item.familyCode, label: item.familyName ? `${item.familyCode} · ${item.familyName}` : item.familyCode, description: `v${item.version} · R${item.revision}` })),
      flowTemplates: this.templates.listOptions().filter((item) => item.caseType === 'bom')
    }
  }

  async create(input: z.infer<typeof createDocumentCenterCaseSchema>, scope: LifecycleScope) {
    if (input.productFamily && !(await this.masterData.listPublishedOptions(scope)).some((item) => item.familyCode === input.productFamily)) {
      throw new DomainRuleViolation('published_product_family_required', 'Select a published Super BOM product family')
    }
    return this.inquiry.createCase({ ...input, scope })
  }
}
