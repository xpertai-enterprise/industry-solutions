import { createHash } from 'node:crypto'
import { z } from 'zod/v3'

const digest = (text: string) => createHash('sha256').update(text).digest('hex')
export const DESCRIPTION_PARSER_REVISION = 'engineering-description@1'
export const descriptionFragmentSchema = z.object({
  start: z.number().int().nonnegative(), end: z.number().int().positive(), text: z.string().min(1),
  status: z.enum(['candidate', 'unprocessed', 'formatting', 'structured', 'identifier', 'ordinary']),
  definitionRef: z.string().min(1).optional(), assignmentRef: z.string().min(1).optional(), value: z.union([z.string(), z.number()]).optional(),
  unit: z.string().optional(), reason: z.string().max(4000).optional()
}).strict()
export const descriptionCoverageSchema = z.object({
  key: z.string().min(1), definitionRef: z.string().min(1), text: z.string().min(1).max(16000), textHash: z.string().regex(/^[a-f0-9]{64}$/),
  occurrenceCount: z.number().int().positive(), parserRevision: z.literal(DESCRIPTION_PARSER_REVISION),
  fragments: z.array(descriptionFragmentSchema).min(1).max(1000),
  classCandidate: z.string().optional(), roleCandidate: z.string().optional(),
  objectClassRef: z.string().optional(), componentRoleRef: z.string().optional(),
  status: z.enum(['review_required', 'reviewed']),
  review: z.object({ actorId: z.string().min(1), reviewedAt: z.string().datetime(), note: z.string().trim().min(1).max(4000) }).strict().optional()
}).strict().superRefine((row, ctx) => {
  if (digest(row.text) !== row.textHash || row.key !== `${row.definitionRef}:${row.textHash}`) ctx.addIssue({ code: 'custom', message: 'description_identity_mismatch' })
  let cursor = 0
  for (const [index, fragment] of row.fragments.entries()) {
    if (fragment.start !== cursor || fragment.end <= fragment.start || row.text.slice(fragment.start, fragment.end) !== fragment.text) ctx.addIssue({ code: 'custom', path: ['fragments', index], message: 'description_fragment_gap_overlap_or_text_mismatch' })
    cursor = fragment.end
    if (['structured', 'identifier', 'candidate'].includes(fragment.status) && (!fragment.definitionRef || fragment.value === undefined)) ctx.addIssue({ code: 'custom', path: ['fragments', index], message: 'description_feature_mapping_required' })
    if (fragment.status === 'ordinary' && !fragment.reason?.trim()) ctx.addIssue({ code: 'custom', path: ['fragments', index], message: 'ordinary_fragment_requires_engineering_reason' })
    if (fragment.status === 'formatting' && !/^[\s_，,;；()（）\[\]【】、/\\]+$/.test(fragment.text)) ctx.addIssue({ code: 'custom', path: ['fragments', index], message: 'engineering_text_cannot_be_formatting' })
  }
  if (cursor !== row.text.length) ctx.addIssue({ code: 'custom', message: 'description_fragment_coverage_incomplete' })
  if (row.status === 'reviewed' && (!row.review || row.fragments.some(f => f.status === 'candidate' || f.status === 'unprocessed'))) ctx.addIssue({ code: 'custom', message: 'description_review_incomplete' })
  if (row.status === 'reviewed' && (!row.objectClassRef || row.objectClassRef === 'source_object')) ctx.addIssue({ code: 'custom', message: 'description_engineering_class_required' })
})
export type DescriptionCoverage = z.infer<typeof descriptionCoverageSchema>
export const atomicDescriptionDefinitions = [
  ['drawing_identifier', '图号标识', 'identity'], ['standard_identifier', '标准号', 'quality'],
  ['material_grade', '材料牌号', 'material'], ['material_family', '材料类别描述', 'material'],
  ['thread_specification', '螺纹规格', 'geometry'], ['dimension_specification', '尺寸规格', 'geometry'],
  ['strength_grade', '紧固件性能等级', 'performance'], ['surface_treatment', '表面处理', 'process'],
  ['component_model', '部件型号/适配型号', 'identity'], ['installation_position', '安装位置', 'geometry'],
  ['part_name', '部件名称', 'identity'], ['rated_voltage_text', '描述电压', 'electrical'],
  ['rated_power_text', '描述功率', 'performance'], ['rated_frequency_text', '描述频率', 'electrical'],
  ['protection_code', '防护等级', 'quality'], ['explosion_protection_text', '防爆标识', 'quality'],
  ['mounting_code', '安装方式代码', 'geometry'], ['insulation_grade', '绝缘等级', 'electrical'],
  ['color_code', '颜色代码', 'process'], ['cooling_code', '冷却方式代码', 'performance']
].map(([key, name, categoryKey]) => ({ key: `description_${key}`, name, categoryKey }))
const rules: [string, RegExp][] = [
  ['standard_identifier', /(?:GB(?:\/T)?|JB(?:\/T)?|Q\/[A-Z]+|DIN|ISO)\s?\d+(?:[.\-]\d+)*/gi],
  ['drawing_identifier', /\b\d+[A-Z]{1,4}\.\d+(?:\.\d+)+(?:-\d+)?/g],
  ['material_grade', /(?:HT\d{3}(?!\d)|QT\d{3}-\d+|Q235[A-D]?|ZCuZn\d+|H62Y?|1Cr18Ni9(?:Ti)?|65Mn|60[Ss]i2MnA|50W350|30Q130|DR\d+-\d+|(?:20|45)钢|双相不锈钢2205|(?:^|(?<=_))304(?=_|$))/g],
  ['strength_grade', /(?:A[24]-\d{2}|(?:4\.8|5\.6|5\.8|6\.8|8\.8|9\.8|10\.9|12\.9)级?|\d+HV|45H|CU2|A140)(?=$|[_\s，,])/g],
  ['surface_treatment', /镀锌钝化|镀银|镀镍|镀铬|发黑|氧化|不处理/g],
  ['thread_specification', /(?<![A-Za-z0-9])M\d+(?:\.\d+)?(?:[xX×]\d+(?:\.\d+)?){0,2}/g],
  ['dimension_specification', /(?:[φΦØ]\d+(?:\.\d+)?(?:[-~至][φΦØ]?\d+(?:\.\d+)?)?|(?:\d+(?:\.\d+)?[xX×*]){1,3}\d+(?:\.\d+)?|(?:L|D)=?\d+(?:\.\d+)?|\d+(?:\.\d+)?mm(?:平方)?)/g],
  ['rated_voltage_text', /(?:≤|<|≥|>)?\d+(?:\.\d+)?(?:[\/、]\d+(?:\.\d+)?)*V/g],
  ['rated_power_text', /\d+(?:\.\d+)?kW/gi], ['rated_frequency_text', /\d+(?:\.\d+)?Hz/gi],
  ['protection_code', /IP\d{2}[A-Z]?/g], ['explosion_protection_text', /(?:Ex\s*d\s*(?:I{1,3}[ABC]?)?(?:\s*T[1-6])?|EXDIICT[1-6]|IIB\/IIC|IIB|IIC|ⅡBⅡC)/g],
  ['mounting_code', /(?:IM)?B(?:35|3|5)|V1/g], ['insulation_grade', /[BFH]级绝缘/g], ['color_code', /RAL\d{4}/g], ['cooling_code', /IC\d{3}/g],
  ['component_model', /(?:WE[X]?\d|YBX?\d|YB\d|H\d{2,3})[-_]?[A-Z0-9]+(?:[-\/][A-Z0-9]+)*(?:_\d{1,2}(?=_))?|(?:62|63)\d{2}(?:-2Z|\/C3)?|J(?:HXG|EM)-\d+|FDMD|TFT|T6650NHN/g],
  ['installation_position', /前端|后端|驱动端|非驱动端|左侧|右侧|NDE|DE/g],
  ['material_family', /玻璃纤维增强聚丙烯|改性聚酯漆包铜圆线|灰铸铁|冷轧钢板|黄铜板|黄铜棒|铸黄铜|圆钢|钢板|钢管|硅钢板|不锈钢|丁腈橡胶|丁晴橡胶|氟橡胶|橡胶|尼龙|复合箔|复合材料|压敏胶标签纸|不干纸胶|绝缘纸/g],
  ['part_name', /(?:隔爆型三相异步电动机|有绕组定子铁[芯心]|轴承外盖|轴承内盖|法兰端盖|端盖|机座|整体安装板|安装板|定子线圈|定子铁[芯心]|铸铝转子|转子|定子|六角头螺栓|内六角圆柱头螺钉|内六角圆柱端紧定螺钉|开槽盘头螺钉|吊环螺钉|六角薄螺母|六角螺母|标准型弹簧垫圈|平垫圈|深沟球轴承|轴承装置|轴承|轴用弹性挡圈|旋转轴唇形密封圈|O形橡胶密封圈|V型轴封环|普通型 平键 B型|密封圈|槽楔|油管|风扇|端罩|导流罩|接线盒盖|接线盒斗|接线盒座|接线螺栓|接线盒|出线斗|连接片|压线板|金属垫圈|垫圈|绝缘|包装箱|铭牌|标牌|引接线|漆包铜圆线|测温接线指示图|注排油装置|轴)/g]
]
const classTerms: [RegExp, string][] = [[/螺栓|螺钉|螺母|垫圈|挡圈/, 'fastener'], [/轴承/, 'bearing_component'], [/端盖|机座|接线盒|端罩/, 'housing_component'], [/线圈|定子|转子/, 'electromagnetic_component'], [/密封|橡胶/, 'seal'], [/标牌|铭牌|指示图/, 'marking'], [/绝缘|槽楔/, 'insulation_component'], [/线|接线/, 'electrical_component'], [/圆钢|钢板|黄铜|复合材料/, 'raw_material']]
export function parseDescription(definitionRef: string, text: string, occurrenceCount: number): DescriptionCoverage {
  const covered = new Uint8Array(text.length), spans: DescriptionCoverage['fragments'] = []
  for (const [definition, pattern] of rules) {
    pattern.lastIndex = 0
    for (const match of text.matchAll(pattern)) {
      const start = match.index!, end = start + match[0].length
      if (covered.subarray(start, end).some(Boolean)) continue
      covered.fill(1, start, end); spans.push({ start, end, text: match[0], status: 'candidate', definitionRef: `description_${definition}`, value: match[0] })
    }
  }
  for (let i = 0; i < text.length;) {
    if (covered[i]) { i++; continue }
    const start = i, formatting = /[\s_，,;；()（）\[\]【】、/\\]/.test(text[i])
    while (i < text.length && !covered[i] && /[\s_，,;；()（）\[\]【】、/\\]/.test(text[i]) === formatting) i++
    spans.push({ start, end: i, text: text.slice(start, i), status: formatting ? 'formatting' : 'unprocessed' })
  }
  const textHash = digest(text), classCandidate = classTerms.find(([pattern]) => pattern.test(text))?.[1]
  const roleCandidate = /后端|NDE/.test(text) ? 'non_drive_end' : /前端|(?<!N)DE/.test(text) ? 'drive_end' : undefined
  return descriptionCoverageSchema.parse({ key: `${definitionRef}:${textHash}`, definitionRef, text, textHash, occurrenceCount, parserRevision: DESCRIPTION_PARSER_REVISION,
    fragments: spans.sort((a, b) => a.start - b.start), classCandidate, roleCandidate, status: 'review_required' })
}

export function validateDescriptionCoverage(rows: DescriptionCoverage[], expected: { key: string; text: string; occurrenceCount: number }[]) {
  const wanted = new Map(expected.map(row => [row.key, row]))
  if (rows.length !== wanted.size || new Set(rows.map(row => row.key)).size !== rows.length) throw new Error('description_coverage_text_set_mismatch')
  for (const row of rows) {
    descriptionCoverageSchema.parse(row)
    const source = wanted.get(row.key)
    if (!source || source.text !== row.text || source.occurrenceCount !== row.occurrenceCount) throw new Error(`description_coverage_source_mismatch:${row.key}`)
  }
}
