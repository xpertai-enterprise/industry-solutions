import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const componentRoot = dirname(fileURLToPath(import.meta.url))
const workspaceRoot = resolve(componentRoot, '../../../../../..')

const project = {
  id: 'project-ontology-preview',
  projectNo: 'QQ-2026-0008',
  name: '30 kW 电机快速报价',
  customerName: '示例客户',
  familyId: 'family-motor',
  superBomVersionId: 'super-bom-motor-v2',
  status: 'technical_locked',
  quantity: 12,
  revision: 7,
  currentPbomMatchRunId: 'match-run-1',
  currentPbomMatchId: 'match-1',
  selectedPbomRootId: 'pbom-root-1',
  selectedPbomCandidateKey: 'candidate-1',
  currentTechnicalRevisionId: 'technical-1',
  family: {
    id: 'family-motor',
    code: 'MOTOR_STD',
    name: '标准电机',
    status: 'active'
  },
  version: {
    id: 'super-bom-motor-v2',
    familyId: 'family-motor',
    version: '2.1.0',
    status: 'published',
    revision: 2
  },
  features: [],
  featureBindings: [],
  facts: [
    {
      id: 'fact-rated-power',
      projectId: 'project-ontology-preview',
      key: 'rated_power',
      value: 30,
      sourceType: 'drawing',
      status: 'confirmed',
      confidence: 0.98,
      evidence: {
        documentId: 'source-motor-drawing',
        runId: 'run-motor-drawing',
        characteristicId: 'characteristic-rated-power',
        page: 1,
        evidenceText: '额定功率 30 kW',
        box: { x: 0.6, y: 0.7, width: 0.1, height: 0.04 }
      },
      revision: 1
    }
  ],
  sources: [
    {
      id: 'source-motor-drawing',
      projectId: 'project-ontology-preview',
      type: 'drawing',
      name: 'motor-30kw.pdf',
      drawingDocumentId: 'drawing-motor-30kw',
      status: 'ready',
      materialExtraction: {
        documentId: 'drawing-motor-30kw',
        runId: 'run-motor-drawing',
        status: 'succeeded',
        observationCount: 1,
        characteristicCount: 1,
        issueCount: 0,
        confirmedCount: 1
      }
    }
  ],
  pbomMatch: {
    runId: 'match-run-1',
    matchId: 'match-1',
    status: 'selected',
    selectedRootId: 'pbom-root-1',
    selectedCandidateKey: 'candidate-1',
    warnings: [],
    candidates: [
      {
        rank: 1,
        candidateKey: 'candidate-1',
        localRootId: 'pbom-root-1',
        detailAvailable: true,
        itemNumber: 'MOTOR-YE3-200L-4',
        name: 'YE3-200L-4',
        version: 'A',
        score: 0.94,
        confidence: 0.91,
        decision: 'matched',
        differenceCount: 0,
        eligible: true,
        disqualificationReasons: [],
        featureDifferences: [],
        roleCoverage: { required: 1, matched: 1, missingRoleKeys: [] }
      }
    ]
  },
  technicalBom: {
    id: 'technical-1',
    projectId: 'project-ontology-preview',
    revisionNo: 3,
    status: 'locked',
    sourceSuperBomVersionId: 'super-bom-motor-v2',
    sourcePbomRootId: 'pbom-root-1',
    sourcePbomMatchRunId: 'match-run-1',
    sourcePbomMatchId: 'match-1',
    sourcePbomCandidateKey: 'candidate-1',
    structureSnapshot: {
      superBomVersionId: 'super-bom-motor-v2',
      nodes: [],
      derivedFacts: []
    },
    factSnapshot: [{ key: 'rated_power', value: 30, sourceType: 'drawing' }],
    componentContextSnapshot: {
      schemaVersion: 1,
      sources: [],
      components: [],
      supplementalAttributes: [],
      excludedCounts: { unvalidated: 0, rejected: 0 }
    },
    validationIssues: [],
    lineCount: 1,
    lines: [
      {
        id: 'technical-line-1',
        revisionId: 'technical-1',
        lineKey: 'L10',
        sourceNodeKey: 'node-10',
        sourceRoleKey: 'stator',
        projectionStatus: 'matched',
        projectionEvidence: ['rated_power=30'],
        nodeType: 'material',
        materialNo: 'STA-200L-30KW',
        description: '定子总成',
        quantity: 1,
        unit: 'EA',
        position: 0,
        level: 1,
        status: 'active',
        sourceType: 'pbom',
        sourceReferences: ['pbom-root-1', 'node-10'],
        ruleTrace: [],
        revision: 1
      }
    ]
  }
}

const family = {
  ...project.family,
  publishedVersionId: project.version.id,
  publishedVersion: project.version
}

export default {
  title: 'Quick Quotation · Ontology Sync Preview',
  workspaceRoot,
  instanceId: 'quick-quotation-ontology-preview',
  component: { root: componentRoot, runtime: 'react' },
  hostContext: {
    manifest: { key: 'quick-quotation' },
    payload: {},
    initialQuery: { page: 1, pageSize: 25, parameters: {} },
    locale: 'zh-Hans',
    theme: { mode: 'light', density: 'compact', tokens: {} },
    debug: { enabled: false, production: true }
  },
  state: {
    projects: [project],
    families: [family],
    ontologyPublication: undefined,
    requestCount: 0,
    mutationCount: 0,
    resizeCount: 0
  },
  async handleRequest(message, { state }) {
    state.requestCount += 1

    if (message.type === 'requestData') {
      const table = message.query?.parameters?.table ?? 'projects'
      if (table === 'project_detail') {
        return {
          data: {
            item: project,
            summary: { tableKey: table },
            meta: { tableKey: table, detail: project }
          }
        }
      }
      if (table === 'projects') {
        return {
          data: {
            items: state.projects,
            total: state.projects.length,
            summary: { tableKey: table },
            meta: {
              tableKey: table,
              table: {
                key: table,
                items: state.projects,
                total: state.projects.length,
                page: 1,
                pageSize: 25
              },
              families: state.families
            }
          }
        }
      }
      throw new Error(`Unsupported preview table '${table}'`)
    }

    if (message.type === 'executeAction') {
      state.mutationCount += 1
      if (message.actionKey === 'publish_quick_quotation_ontology') {
        state.ontologyPublication = {
          resourceId: 'bom-quotation-qq-2026-0008',
          snapshotId: 'snapshot-preview-1',
          graphVersion: 'graph-preview-1',
          sourceVersion: 'project-r7.tbom-r3',
          counts: { entities: 12, relations: 15, actions: 0, triples: 146 },
          warnings: []
        }
        return { data: { success: true, data: state.ontologyPublication } }
      }
      if (message.actionKey === 'refresh') {
        return { data: { success: true } }
      }
      return { data: { success: true } }
    }

    throw new Error(`Unsupported preview request '${message.type}'`)
  },
  handleEvent(message, { state }) {
    if (message.type === 'resize') state.resizeCount += 1
  }
}
