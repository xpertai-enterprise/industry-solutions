jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))
import { DataSource, In } from 'typeorm'
import { LifecycleCaseEntity } from '../../../infrastructure/entities'
import { LifecycleQueryService } from '../lifecycle-query.service'
import { CaseKnowledgeScopeService } from '../../nodes/source-package/case-knowledge-scope.service'

const scope = { tenantId: 'tenant', organizationId: 'org', userId: 'user', xpertId: 'assistant' }

function fixture() {
  const dataSource = new DataSource({ type: 'postgres', driver: {} })
  const findAndCount = jest.spyOn(dataSource.getRepository(LifecycleCaseEntity), 'findAndCount').mockResolvedValue([[], 0])
  return {
    findAndCount,
    flow: new LifecycleQueryService(dataSource, undefined!, undefined!),
    documents: new CaseKnowledgeScopeService(dataSource, undefined!, undefined!, undefined!)
  }
}

it.each([undefined, '汽车电机'])('restricts every workflow catalog search branch before counting and paging: %s', async search => {
  const f = fixture()
  await f.flow.listCases(scope, 2, 10, search, ['allowed-case'])
  const options = f.findAndCount.mock.calls[0][0]!
  expect(options).toMatchObject({ skip: 10, take: 10 })
  for (const where of Array.isArray(options.where) ? options.where : [options.where]) {
    expect(where).toMatchObject({ tenantId: 'tenant', organizationId: 'org', id: In(['allowed-case']) })
  }
  await f.flow.listCases(scope, 1, 10, search, [])
  const denied = f.findAndCount.mock.calls[1][0]!.where
  for (const where of Array.isArray(denied) ? denied : [denied]) expect(where).toMatchObject({ id: In([]) })
})

it.each([undefined, 'denied-case', 'allowed-case'])('intersects document center selection with available projects: %s', async selectedCaseId => {
  const f = fixture()
  await f.documents.listCaseScopes(scope, 2, 10, '汽车电机', 'AUTO-CUSTOMER', selectedCaseId, ['allowed-case'])
  const options = f.findAndCount.mock.calls[0][0]!
  expect(options).toMatchObject({ skip: 10, take: 10 })
  const allowed = selectedCaseId === 'denied-case' ? [] : ['allowed-case']
  for (const where of Array.isArray(options.where) ? options.where : [options.where]) {
    expect(where).toMatchObject({ tenantId: 'tenant', organizationId: 'org', customerCode: 'AUTO-CUSTOMER', id: In(allowed) })
  }
})
