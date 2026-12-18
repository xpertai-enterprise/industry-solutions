import type { CanonicalEmbeddingDocument, MaterialEmbeddingView, MaterialScope } from '../contracts'

export type MaterialVectorRecall = {
  materialMasterId: string
  view: MaterialEmbeddingView
  score: number
  rank: number
}

export abstract class MaterialVectorIndexPort {
  abstract indexMaterial(scope: MaterialScope, materialId: string, xpertId: string): Promise<{ indexed: number; skipped: number; status: string }>
  abstract recall(
    scope: MaterialScope,
    documents: CanonicalEmbeddingDocument[],
    topKByView: Record<MaterialEmbeddingView, number>
  ): Promise<{ items: MaterialVectorRecall[]; warnings: string[] }>
}

