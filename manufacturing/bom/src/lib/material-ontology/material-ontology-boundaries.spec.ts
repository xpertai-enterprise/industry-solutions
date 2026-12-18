import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { MaterialPriceCondition, MaterialPriceList } from '../material-pricing/material-pricing.entities'
import { DrawingStandardizationCase } from '../drawing-material/drawing-material.entities'
import { MaterialIdentityDecision, MaterialMatchJudgement } from './entities'
import { QuickQuotePriceDecision } from '../quick-quotation/quick-quotation.entities'

describe('material domain boundaries', () => {
  it('keeps ontology core independent from drawing and quick-quotation modules', () => {
    const core = join(__dirname)
    const imports = sourceFiles(core).flatMap((file) => {
      const source = readFileSync(file, 'utf8')
      return [...source.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((match) => ({ file, path: match[1] }))
    })
    expect(imports.filter((item) => item.path.includes('/drawing-material') || item.path.includes('/quick-quotation'))).toEqual([])
  })

  it('uses distinct persistence aggregates for identity, Agent judgement, and quote price decisions', () => {
    expect(MaterialIdentityDecision).not.toBe(MaterialMatchJudgement)
    expect(MaterialMatchJudgement).not.toBe(QuickQuotePriceDecision)
    expect(MaterialPriceList).not.toBe(MaterialPriceCondition)
    expect(DrawingStandardizationCase).not.toBe(MaterialIdentityDecision)
  })
})

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name)
    return statSync(path).isDirectory()
      ? sourceFiles(path)
      : path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [path] : []
  })
}
