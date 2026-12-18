import type { ProductRequirementGapEntity } from './entities'
import type { StudioEvolution } from './ui-contracts'
import { groupRequirementRecords } from './requirement-equivalence'

/** Read-time compatibility for old duplicates; requests and executions retain their original IDs. */
export function projectRequirementGroups(evolution: StudioEvolution, records: ProductRequirementGapEntity[]): StudioEvolution {
  const rows = evolution.gaps.map(gap => ({ ...gap, contextArtifactId: records.find(row => row.id === gap.id)?.contextArtifactId }))
  const gaps = groupRequirementRecords(rows).map(({ representative, members, evidence }) => {
    const { contextArtifactId: _context, ...gap } = representative
    return { ...gap, supersededById: undefined, mergedGapIds: members.map(member => member.id), input: { ...gap.input, evidence } }
  })
  return { ...evolution, gaps }
}
