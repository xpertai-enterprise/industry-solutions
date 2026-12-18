jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
import { bomLifecycleConfigFormSchema, bomLifecycleConfigSchema } from './bom-lifecycle.config'

it('keeps the tenant evaluation model out of plugin Settings while still parsing existing configs', () => {
  expect('featureEvaluationModel' in bomLifecycleConfigFormSchema.properties).toBe(false)
  expect(Object.keys(bomLifecycleConfigFormSchema.properties).sort()).toEqual(
    Object.keys(bomLifecycleConfigSchema.shape).filter((key) => key !== 'featureEvaluationModel').sort()
  )
  expect(bomLifecycleConfigSchema.parse({
    featureEvaluationModel: { copilotId: '25d2c170-4980-41b3-9022-0736c0d27e32', model: 'qwen3.6-flash' }
  }).featureEvaluationModel).toEqual({ copilotId: '25d2c170-4980-41b3-9022-0736c0d27e32', model: 'qwen3.6-flash' })
})
