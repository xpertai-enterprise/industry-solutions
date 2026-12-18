import {
  DEFAULT_BOM_DOCUMENT_INTAKE_MATCHING_YAML,
  DEFAULT_BOM_DOCUMENT_INTAKE_MATCHING_CONFIG,
  BomDocumentIntakePluginConfigSchema,
  parseBomDocumentIntakeConfigYaml,
  readBomDocumentIntakePluginEnvDefaults,
  resolveBomDocumentIntakePluginConfig,
  stringifyBomDocumentIntakeMatchingConfig
} from './bom-document-intake.config'

describe('BomDocumentIntakePluginConfig', () => {
  const originalEnv = process.env

  afterEach(() => {
    process.env = originalEnv
  })

  it('defaults to a stronger structured profile field weight for matching', () => {
    expect(DEFAULT_BOM_DOCUMENT_INTAKE_MATCHING_CONFIG.scoring.structuredWeight).toBe(0.72)
    expect(DEFAULT_BOM_DOCUMENT_INTAKE_MATCHING_CONFIG.scoring.protocolWeight).toBe(0.08)
    expect(DEFAULT_BOM_DOCUMENT_INTAKE_MATCHING_CONFIG.scoring.componentWeight).toBe(0.15)
  })

  it('defaults drawing similarity to explainable hybrid scoring', () => {
    const resolved = resolveBomDocumentIntakePluginConfig({}, {})

    expect(resolved.drawingCharacteristics.similarity).toMatchObject({
      enabled: true,
      topK: 10,
      minScore: 0.25,
      structuredWeight: 0.7,
      semanticWeight: 0.3,
      needsReviewPenalty: 0.85
    })
  })

  it('builds default matching YAML from the real plugin defaults', () => {
    const parsed = parseBomDocumentIntakeConfigYaml(DEFAULT_BOM_DOCUMENT_INTAKE_MATCHING_YAML)
    const resolved = resolveBomDocumentIntakePluginConfig(parsed, {})

    expect(DEFAULT_BOM_DOCUMENT_INTAKE_MATCHING_YAML).toContain('fieldWeights:')
    expect(DEFAULT_BOM_DOCUMENT_INTAKE_MATCHING_YAML).toContain('# 结构化字段权重')
    expect(DEFAULT_BOM_DOCUMENT_INTAKE_MATCHING_YAML).toContain('# 电机系列/型号权重')
    expect(DEFAULT_BOM_DOCUMENT_INTAKE_MATCHING_YAML).toContain('# 最终推荐置信度')
    expect(DEFAULT_BOM_DOCUMENT_INTAKE_MATCHING_YAML).toContain('model: 14')
    expect(DEFAULT_BOM_DOCUMENT_INTAKE_MATCHING_YAML).not.toContain('voltage_v_list')
    expect(resolved.matching).toEqual(DEFAULT_BOM_DOCUMENT_INTAKE_MATCHING_CONFIG)
    expect(stringifyBomDocumentIntakeMatchingConfig(undefined)).toBe(DEFAULT_BOM_DOCUMENT_INTAKE_MATCHING_YAML)
  })

  it('accepts matching as a JSON string and rejects invalid strings', () => {
    expect(
      BomDocumentIntakePluginConfigSchema.parse({
        matching: JSON.stringify({
          defaultTopK: 3,
          fieldWeights: {
            customTorque: 0.27
          },
          scoring: {
            structuredWeight: 0.8
          }
        })
      }).matching
    ).toEqual(expect.any(String))

    expect(() =>
      BomDocumentIntakePluginConfigSchema.parse({
        matching: '{'
      })
    ).toThrow()
  })

  it('accepts matching weights as YAML and normalizes supported aliases', () => {
    const parsed = parseBomDocumentIntakeConfigYaml(`
model: 10
power_kw: 9
frame_size: 8
explosion_proof: 7
`)
    const resolved = resolveBomDocumentIntakePluginConfig(parsed, {})

    expect(resolved.matching.fieldWeights.model).toBe(10)
    expect(resolved.matching.fieldWeights.power_kw).toBe(9)
    expect(resolved.matching.fieldWeights.powerKw).toBe(9)
    expect(resolved.matching.fieldWeights.frameSize).toBe(8)
    expect(resolved.matching.fieldWeights.explosionProofGrade).toBe(7)
  })

  it('accepts matching config as YAML in plugin config schema', () => {
    const parsed = BomDocumentIntakePluginConfigSchema.parse({
      matching: `
defaultTopK: 3
fieldWeights:
  model: 12
  power_kw: 11
`
    })
    const resolved = resolveBomDocumentIntakePluginConfig(parsed, {})

    expect(resolved.matching.defaultTopK).toBe(3)
    expect(resolved.matching.fieldWeights.model).toBe(12)
    expect(resolved.matching.fieldWeights.powerKw).toBe(11)
  })

  it('deep merges matching config with plugin config taking priority over env and code defaults', () => {
    const resolved = resolveBomDocumentIntakePluginConfig(
      {
        timeoutMs: 1000,
        matching: JSON.stringify({
          defaultTopK: 3,
          fieldWeights: {
            customTorque: 0.27
          },
          scoring: {
            structuredWeight: 0.8
          }
        })
      },
      {
        apiBaseUrl: 'https://data-xpert.example.com/api',
        defaultOntologyResourceId: 'env-ontology',
        timeoutMs: 22000,
        matching: {
          maxTopK: 20,
          fieldWeights: {
            customVoltageClass: 0.18
          },
          scoring: {
            protocolWeight: 0.12
          }
        }
      }
    )

    expect(resolved.apiBaseUrl).toBe('https://data-xpert.example.com/api')
    expect(resolved.defaultOntologyResourceId).toBe('env-ontology')
    expect(resolved.timeoutMs).toBe(1000)
    expect(resolved.matching.defaultTopK).toBe(3)
    expect(resolved.matching.maxTopK).toBe(20)
    expect(resolved.matching.fieldWeights.customTorque).toBe(0.27)
    expect(resolved.matching.fieldWeights.customVoltageClass).toBe(0.18)
    expect(resolved.matching.fieldWeights.model).toBe(DEFAULT_BOM_DOCUMENT_INTAKE_MATCHING_CONFIG.fieldWeights.model)
    expect(resolved.matching.scoring.structuredWeight).toBe(0.8)
    expect(resolved.matching.scoring.protocolWeight).toBe(0.12)
    expect(resolved.matching.scoring.componentWeight).toBe(
      DEFAULT_BOM_DOCUMENT_INTAKE_MATCHING_CONFIG.scoring.componentWeight
    )
  })

  it('keeps existing data-xpert API environment fallbacks', () => {
    process.env = {
      ...originalEnv,
      DATA_XPERT_API_BASE_URL: 'https://env-data-xpert.example.com',
      DATA_XPERT_DEFAULT_ONTOLOGY_RESOURCE_ID: 'ontology-env',
      DATA_XPERT_API_TIMEOUT_MS: '23000'
    }

    const resolved = resolveBomDocumentIntakePluginConfig({}, readBomDocumentIntakePluginEnvDefaults())

    expect(resolved.apiBaseUrl).toBe('https://env-data-xpert.example.com')
    expect(resolved.defaultOntologyResourceId).toBe('ontology-env')
    expect(resolved.timeoutMs).toBe(23000)
    expect(resolved.matching.defaultTopK).toBe(DEFAULT_BOM_DOCUMENT_INTAKE_MATCHING_CONFIG.defaultTopK)
  })

})
