import { z } from 'zod/v3'
const text = z.string().trim().min(1)
export const evidence = z.object({
  quote: text.max(8000).optional().describe('Optional description or excerpt. With ref, exact quotation is not required; the server retains the actual source passage.'),
  ref: text.max(240).optional().describe('Preferred: copy evidenceRef from a read passage. Sufficient by itself; no need to transcribe the passage.')
}).strict().refine(v => Boolean(v.ref || v.quote), 'Provide evidence.ref or a uniquely matching quote')
const draft = text.describe('Copy the latest draft reference returned by a tool, unchanged. It includes the revision; never construct or increment it.')
const quantity = z.number().finite().positive()
const feature = z.object({ key: text.max(160), value: z.union([text.max(8000), z.number().finite(), z.boolean(), z.array(text.max(500)).min(1).max(100)]), evidence, resolutionEvidence: evidence.optional() }).strict()
export const begin = z.object({
  requestKey: text.max(100).describe('A short business label unique to this import in this chat, e.g. motor-D-update. Reuse on retries. No UUID needed.'),
  files: z.array(z.object({ path: text.max(1000), processor: text.max(160).optional() }).strict()).min(1).max(20),
  authorization: text.max(1000).describe('Summarize the user instruction authorizing import and activation.'),
  importId: z.string().uuid().optional().describe('Only when supplementing an unfinished import; copy its ID.'),
  inspectOnly: z.boolean().optional()
}).strict()
export const read = z.object({ importId: z.string().uuid(), source: text.optional().describe('Copy S1/S2 from the source list; omit to read the next unread source.'), offset: z.number().int().min(0).default(0), limit: z.number().int().min(1).max(100).default(50) }).strict()
export const prepare = z.object({
  importId: z.string().uuid(),
  mode: z.enum(['new', 'replace', 'delta']),
  itemNumber: text.max(160).optional().describe('Required only for new products.'),
  name: text.max(300).optional().describe('Required only for new products.'),
  superBomVersionId: z.string().uuid().optional().describe('Required only for new products; updates inherit the base binding.'),
  baseRootId: z.string().uuid().optional().describe('Required for replace/delta; copy the exact existing revision ID.'),
  sourceRevision: text.max(80),
  evidence
}).strict()
export const nodes = z.object({
  draft,
  root: z.object({ nodeKey: text.max(180), quantity, unit: text.max(40), description: z.string().max(8000).optional(), evidence }).strict().optional().describe('Root identity comes from the target. Root has no Super BOM component mapping.'),
  components: z.array(z.object({ nodeKey: text.max(180), parentNodeKey: text.max(180), itemNumber: text.max(160), name: text.max(300), quantity, unit: text.max(40), mapping: text.max(400).describe('Copy one mapping key from componentMappings. Do not supply role/type separately.'), description: z.string().max(8000).optional(), evidence }).strict()).max(100).optional(),
  remove: z.array(z.object({ nodeKey: text.max(180), subtree: z.boolean().describe('Explicitly authorize deletion of descendants; false rejects a non-leaf deletion.'), evidence }).strict()).max(100).optional()
}).strict()
export const features = z.object({
  draft,
  root: z.array(feature).max(100).optional().describe('Whole-product features; never supply a nodeKey here.'),
  components: z.array(z.object({ nodeKey: text.max(180), values: z.array(feature).min(1).max(100) }).strict()).max(100).optional()
}).strict()
export const validate = z.object({ draft }).strict()
export const finalize = z.object({ draft }).strict()
export const get = z.object({ importId: z.string().uuid(), draft: draft.optional(), offset: z.number().int().min(0).default(0), limit: z.number().int().min(1).max(100).default(50) }).strict()
