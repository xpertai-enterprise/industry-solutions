jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
import { pbomExecutionMetrics } from './pbom-execution-metrics'

it('counts tasks by status across scoped revision lineages without duplicating current roots', async () => {
  const query = { innerJoin: jest.fn().mockReturnThis(), where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), addSelect: jest.fn().mockReturnThis(), groupBy: jest.fn().mockReturnThis(), getRawMany: jest.fn(async () => [{ status: 'succeeded', count: '125', extracted: '200' }, { status: 'running', count: '2', extracted: '0' }, { status: 'failed', count: '3', extracted: '0' }]) }
  const manager = { getRepository: () => ({ createQueryBuilder: () => query }) }
  const result = await pbomExecutionMetrics(manager as never, { tenantId: 'tenant', organizationId: 'org' }, [{ rootExternalKey: 'AUTO-MOTOR' }, { rootExternalKey: 'AUTO-MOTOR' }])
  expect(result).toEqual({ total: 130, succeeded: 125, running: 2, queued: 0, failed: 3, extracted: 200 })
  expect(query.where).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 'tenant', organizationId: 'org' }))
  expect(query.andWhere).toHaveBeenCalledWith('source.rootExternalKey IN (:...keys)', { keys: ['AUTO-MOTOR'] })
  expect(query.innerJoin).toHaveBeenCalledWith(expect.any(Function), 'source', 'source.id = run.rootId AND source.scopeKey = run.scopeKey')
})
it('does not query task history for an empty selected scope', async () => {
  const getRepository = jest.fn()
  expect(await pbomExecutionMetrics({ getRepository } as never, {}, [])).toMatchObject({ total: 0, queued: 0, running: 0, succeeded: 0, failed: 0 })
  expect(getRepository).not.toHaveBeenCalled()
})
