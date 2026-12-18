import { BadRequestException } from '@nestjs/common'
import { BomCreationGateway } from './bom-creation.gateway'
import { BomDocumentIntakeService } from './bom-document-intake.service'
import { BomChangeDetail, BomWorkOrder } from './entities'

describe('BomDocumentIntakeService', () => {
  function createTransactionalService(existingWorkOrder?: Partial<BomWorkOrder>) {
    const txWorkOrderRepository = {
      findOne: jest.fn(async () => existingWorkOrder ?? null),
      create: jest.fn((input: any) => input),
      save: jest.fn(async (input: any) => ({ ...input, id: input.id ?? 'work-order-1' }))
    }
    const txChangeRepository = {
      create: jest.fn((input: any) => input),
      delete: jest.fn(async () => ({ affected: 1 })),
      save: jest.fn(async (input: any) => input)
    }
    const manager = {
      getRepository: jest.fn((entity: unknown) => {
        if (entity === BomWorkOrder) {
          return txWorkOrderRepository
        }
        if (entity === BomChangeDetail) {
          return txChangeRepository
        }
        throw new Error('Unknown repository')
      })
    }
    const workOrderRepository = {
      manager: {
        transaction: jest.fn(async (callback: (manager: typeof manager) => unknown) => callback(manager))
      }
    }
    const service = new BomDocumentIntakeService(
      workOrderRepository as any,
      {} as any,
      new BomCreationGateway()
    )

    return {
      service,
      txWorkOrderRepository,
      txChangeRepository
    }
  }

  it('saves a parsed work order and BOM change detail rows in one transaction', async () => {
    const { service, txWorkOrderRepository, txChangeRepository } = createTransactionalService()

    const workOrder = await service.saveParsedWorkOrder(
      {
        workOrder: {
          workOrderNo: 'WO-1',
          motorModel: 'YBX4-225S-4THWF2',
          documentText: '接线盒 增加主接线盒用格兰 6G17-06315-TWW，2个/台；'
        },
        changes: [
          {
            bomSection: '接线盒',
            operationType: 'add',
            afterCode: '6G17-06315-TWW',
            quantity: '2个/台',
            confidence: 0.91
          }
        ]
      },
      {
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        userId: 'user-1',
        assistantId: 'assistant-1'
      }
    )

    expect(txWorkOrderRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        workOrderNo: 'WO-1',
        motorModel: 'YBX4-225S-4THWF2',
        status: 'parsed'
      })
    )
    expect(txChangeRepository.save).toHaveBeenCalledWith([
      expect.objectContaining({
        workOrderId: 'work-order-1',
        operationType: 'add',
        afterCode: '6G17-06315-TWW',
        reviewStatus: 'pending'
      })
    ])
    expect(workOrder.changes).toHaveLength(1)
  })

  it('replaces existing uncommitted detail rows for the same work order by default', async () => {
    const { service, txChangeRepository } = createTransactionalService({
      id: 'work-order-1',
      workOrderNo: 'WO-1',
      status: 'reviewing',
      createdById: 'original-user'
    })

    await service.saveParsedWorkOrder(
      {
        workOrder: {
          workOrderNo: 'WO-1'
        },
        changes: [
          {
            bomSection: '定子',
            operationType: 'modify',
            afterCode: '9YX01-0950-303'
          }
        ]
      },
      {
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        userId: 'user-1',
        assistantId: 'assistant-1'
      }
    )

    expect(txChangeRepository.delete).toHaveBeenCalledWith({
      workOrderId: 'work-order-1',
      tenantId: 'tenant-1',
      organizationId: 'org-1'
    })
  })

  it('blocks commit while changes are pending', async () => {
    const workOrderRepository = {
      findOne: jest.fn(async () => ({ id: 'work-order-1', status: 'reviewing' }))
    }
    const changeRepository = {
      count: jest.fn(async () => 1)
    }
    const service = new BomDocumentIntakeService(
      workOrderRepository as any,
      changeRepository as any,
      new BomCreationGateway()
    )

    await expect(
      service.commitApprovedChanges(
        {
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1'
        },
        'work-order-1'
      )
    ).rejects.toBeInstanceOf(BadRequestException)
  })
})
