import { z } from 'zod/v3'

export const CASE_PROJECT_TABLE = 'case_project'
export const OPEN_CASE_PROJECT_ACTION = 'open_case_project'
export const caseProjectSelectionSchema = z.object({
  projectId: z.string().uuid().nullable(),
  projectName: z.string().nullable(),
  case: z.object({ id: z.string().uuid(), caseNo: z.string(), title: z.string(), viewKey: z.string(), flowTemplateKey: z.string(), flowTemplateVersion: z.number(), customerCode: z.string().optional() }).nullable(),
  status: z.enum(['personal', 'unlinked', 'pending', 'ready']),
  publicWorkbenchOnly: z.literal(true).optional(),
  readOnly: z.boolean().optional()
})
export type CaseProjectSelection = z.infer<typeof caseProjectSelectionSchema>
export const openCaseProjectSchema = z.object({ caseId: z.string().uuid() }).strict()
