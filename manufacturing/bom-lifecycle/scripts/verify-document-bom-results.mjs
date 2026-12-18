#!/usr/bin/env node
/** Read-only verification of result JSON exported by Document BOM Studio. No credentials or installed IDs are embedded. */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createHash } from 'node:crypto'

function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`
  if (value !== null && typeof value === 'object') return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`
  return JSON.stringify(value)
}
const files = process.argv.slice(2)
assert(files.length, 'Pass one or more exported document BOM result JSON files')
for (const file of files) {
  const result = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert.equal(result.schemaVersion, 'document-bom-result@1')
  assert.equal(result.case.status, 'completed')
  assert(result.products.length > 0)
  const ids = new Set()
  for (const product of result.products) {
    assert(!ids.has(product.productLineId), 'Duplicate product identity'); ids.add(product.productLineId)
    const artifacts = new Map(product.artifacts.map((artifact) => [artifact.id, artifact]))
    for (const artifact of artifacts.values()) {
      assert.equal(createHash('sha256').update(stable(artifact.payload)).digest('hex'), artifact.contentHash, 'Artifact payload hash mismatch')
      for (const reference of Object.values(artifact.inputArtifacts)) assert(artifacts.has(reference), 'Artifact reference belongs outside this product')
    }
    const current = (key) => { const artifact = artifacts.get(product.currentArtifacts[key]); assert(artifact, `Missing current ${key}`); return artifact }
    const match = current('match').payload
    assert(match.selectedRootId && match.candidates.some((candidate) => candidate.id === match.selectedRootId && candidate.eligible), 'Selected reference must be eligible')
    assert(current('features').payload.observations.every((feature) => feature.evidence.length > 0), 'Features require evidence')
    if (product.phase === 'reused') {
      assert.equal(product.currentArtifacts.bom, undefined)
      assert.equal(current('reuse').payload.matchId, product.currentArtifacts.match)
      assert.equal(current('plan').payload.operations.length, 0)
    } else {
      assert.equal(product.phase, 'locked')
      const bom = current('bom').payload
      assert(bom.lockedAt && bom.lockedById)
      const validation = current('validation').payload
      assert.deepEqual(validation.issues, [])
      assert.equal(artifacts.get(validation.bomArtifactId)?.contentHash, validation.bomContentHash)
      const nodes = new Map(bom.lines.filter((node) => node.status === 'active').map((node) => [node.key, node]))
      assert.equal([...nodes.values()].filter((node) => !node.parentKey).length, 1)
      for (const node of nodes.values()) {
        assert(node.quantity > 0 && node.materialStatus === 'formal' && node.materialNo)
        const visited = new Set([node.key]); let parent = node.parentKey
        while (parent) { assert(nodes.has(parent), 'Parent must exist'); assert(!visited.has(parent), 'BOM must be acyclic'); visited.add(parent); parent = nodes.get(parent).parentKey }
      }
    }
  }
  console.log(JSON.stringify({ file, template: result.template, products: result.products.length, result: 'passed' }))
}
