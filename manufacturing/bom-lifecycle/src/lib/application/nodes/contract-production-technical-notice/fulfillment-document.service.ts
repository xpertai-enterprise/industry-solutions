import { Injectable } from '@nestjs/common'
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  PageNumber,
  PageOrientation,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType
} from 'docx'
import type { JsonObject, JsonValue } from '../../../domain/types'
import type { FulfillmentLifecycleService } from './fulfillment-lifecycle.service'

export type FulfillmentWorkbench = Awaited<ReturnType<FulfillmentLifecycleService['getWorkbench']>>
export type FulfillmentDocumentKind = 'contract' | 'production'

export interface GeneratedFulfillmentDocument {
  buffer: Buffer
  fileName: string
  mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
}

const DOCX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' as const
const DOCUMENT_FONT = {
  // Use one Unicode font for every script slot. LibreOffice resolves mixed
  // Chinese/Latin runs through ascii/hAnsi before eastAsia; keeping Arial in
  // those slots renders Chinese as tofu even when eastAsia is configured.
  ascii: 'Arial Unicode MS',
  hAnsi: 'Arial Unicode MS',
  eastAsia: 'Arial Unicode MS',
  cs: 'Arial Unicode MS',
  hint: 'eastAsia'
} as const
const CELL_BORDER = { style: BorderStyle.SINGLE, size: 4, color: 'B7B7B7' }
const BORDERS = { top: CELL_BORDER, bottom: CELL_BORDER, left: CELL_BORDER, right: CELL_BORDER, insideHorizontal: CELL_BORDER, insideVertical: CELL_BORDER }

@Injectable()
export class FulfillmentDocumentService {
  async export(kind: FulfillmentDocumentKind, data: FulfillmentWorkbench): Promise<GeneratedFulfillmentDocument> {
    if (kind === 'contract') return this.contract(data)
    if (kind === 'production') return this.production(data)
    throw new Error('Unsupported fulfillment document kind')
  }

  async contract(data: FulfillmentWorkbench): Promise<GeneratedFulfillmentDocument> {
    if (!data.contract || !data.quotation) throw new Error('请先生成合同包')
    const snapshot = object(data.contract.snapshot)
    const seller = text(snapshot['sellerName']) || '出卖人'
    const buyer = text(snapshot['buyerName']) || data.quotation.customerName || data.case.customerCode || '买受人'
    const contractNo = text(snapshot['contractNo']) || `${data.case.caseNo}-CT-R${data.contract.revision}`
    const buyerContractNo = text(snapshot['buyerContractNo'])
    const clauses = arrayOfObjects(snapshot['clauses'])
    const productRows = data.quotation.lines.map((line) => new TableRow({ children: [
      cell(String(line.position), 520), cell(line.itemCode, 900), cell(line.description, 1800), cell(line.specification ?? '', 2800),
      cell(formatNumber(line.quantity), 620), cell(line.unit, 620), cell(formatMoney(line.unitPrice), 850), cell(formatMoney(line.lineAmount), 900)
    ] }))
    const document = new Document({
      styles: documentStyles(),
      sections: [{
        properties: { page: { size: { orientation: PageOrientation.LANDSCAPE }, margin: { top: 560, right: 560, bottom: 560, left: 560 } } },
        headers: { default: documentHeader(data.case.caseNo, contractNo) }, footers: { default: documentFooter() },
        children: [
          title('汽车产品买卖合同', 'Sales Contract for Automotive Products'),
          twoColumnFacts([
            ['出卖人 Seller', seller], ['出卖人合同编号', contractNo], ['买受人 Buyer', buyer], ['买受人合同编号', buyerContractNo || '—'],
            ['项目 Project', data.case.title], ['签订地点', text(snapshot['signingPlace']) || '—'], ['最终用户 End User', text(snapshot['endUser']) || '—'], ['签订日期', text(snapshot['signingDate']) || '—']
          ]),
          sectionHeading('第一条：标的、数量、价款及交货时间'),
          new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, borders: BORDERS, rows: [
            headerRow(['序号', '型号/编码', '产品名称', '规格与技术特征', '数量', '单位', `单价(${data.quotation.currency})`, `总价(${data.quotation.currency})`]),
            ...productRows,
            new TableRow({ children: [cell('合计', 520, { bold: true }), cell('', 900), cell('', 1800), cell('含税总价', 2800, { bold: true }), cell('', 620), cell('', 620), cell('', 850), cell(formatMoney(data.quotation.totalAmount), 900, { bold: true })] })
          ] }),
          paragraph(`大写金额：${text(snapshot['amountInWords']) || '以系统锁定报价金额为准'}。`, { bold: true }),
          sectionHeading('合同条款'),
          ...contractClauses(clauses, snapshot),
          sectionHeading('技术附件（受控需求基线摘要）'),
          requirementTable(data),
          sectionHeading('双方信息及签署'),
          partyTable(snapshot, seller, buyer),
          paragraph('本文件由 Xpert BOM Lifecycle 根据锁定报价、锁定需求基线和合同包快照生成；签署、生效及盖章仍由双方授权人员完成。', { color: '666666', size: 18 })
        ]
      }]
    })
    return generated(document, `${contractNo}-汽车产品买卖合同.docx`)
  }

  async production(data: FulfillmentWorkbench): Promise<GeneratedFulfillmentDocument> {
    if (!data.production || !data.contract || !data.technicalBom) throw new Error('请先生成报产单')
    const snapshot = object(data.production.snapshot)
    const productionNo = text(snapshot['productionNo']) || `${data.case.caseNo}-PR-${short(data.production.id)}`
    const productLines = data.quotation?.lines ?? []
    const specialConditions = (strings(snapshot['specialConditions']).length
      ? strings(snapshot['specialConditions'])
      : data.requirements.filter((item) => ['high', 'critical'].includes(item.riskLevel)).map(requirementSentence))
      .slice(0, 12)
    const document = new Document({
      styles: documentStyles(),
      sections: [{
        properties: { page: { size: { orientation: PageOrientation.LANDSCAPE }, margin: { top: 600, right: 600, bottom: 600, left: 600 } } },
        headers: { default: documentHeader(data.case.caseNo, productionNo) }, footers: { default: documentFooter() },
        children: [
          title('报产单', 'Production Release'),
          twoColumnFacts([
            ['报产单编号', productionNo], ['合同包版本', `CT-R${data.contract.revision}`], ['项目名称', data.case.title], ['合同编号', data.contract.externalContractId || text(object(data.contract.snapshot)['contractNo']) || '—'],
            ['客户/最终用户', text(snapshot['customerName']) || data.quotation?.customerName || data.case.customerCode || '—'], ['技术 BOM 版本', `TBOM-R${data.technicalBom.revision}`],
            ['项目所在地', text(snapshot['projectLocation']) || '—'], ['要求交付日期', text(snapshot['requiredDeliveryDate']) || '—']
          ]),
          sectionHeading('产品报产明细'),
          new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, borders: BORDERS, rows: [
            headerRow(['序号', '产品编码', '产品名称', '规格型号/技术特征', '数量', '单位', '备注']),
            ...(productLines.length ? productLines : [{ position: 1, itemCode: data.case.caseNo, description: data.case.title, specification: `技术 BOM R${data.technicalBom.revision}`, quantity: 1, unit: 'SET', remark: '' }]).map((line) => new TableRow({ children: [cell(String(line.position), 500), cell(line.itemCode, 1300), cell(line.description, 1900), cell(line.specification ?? '', 3200), cell(formatNumber(line.quantity), 650), cell(line.unit, 650), cell(line.remark ?? '', 1400)] }))
          ] }),
          sectionHeading('通用技术条件'),
          ...bulletList(strings(snapshot['generalConditions']).length ? strings(snapshot['generalConditions']) : ['按已签合同、锁定需求基线和技术 BOM 组织生产。', '所有材料、工艺、检验和随机文件应满足合同附件及适用标准。']),
          sectionHeading('特殊技术条件'),
          ...bulletList(specialConditions),
          sectionHeading('随附资料与认证'),
          ...bulletList(strings(snapshot['attachments']).length ? strings(snapshot['attachments']) : ['产品合格证', '出厂试验报告', '外形及安装图', '装箱清单']),
          sectionHeading('审批与系统回执'),
          twoColumnFacts([
            ['编制', text(snapshot['preparedBy']) || '—'], ['审核', text(snapshot['reviewedBy']) || '—'], ['批准', text(snapshot['approvedBy']) || '—'], ['ERP/MES 单号', data.production.externalProductionId || '—']
          ]),
          paragraph('本报产单以已签合同和锁定技术 BOM 为配置基准；任何变更必须通过受控技术通知单闭环。', { bold: true })
        ]
      }]
    })
    return generated(document, `${productionNo}-报产单.docx`)
  }

}

function documentStyles() {
  return {
    default: { document: { run: { font: DOCUMENT_FONT, size: 20 }, paragraph: { spacing: { after: 80, line: 260 } } } },
    paragraphStyles: [{ id: 'DocHeading', name: 'Document Heading', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: DOCUMENT_FONT, bold: true, size: 26, color: '1F2937' }, paragraph: { spacing: { before: 220, after: 100 }, keepNext: true } }]
  }
}

function documentHeader(caseNo: string, documentNo: string) { return new Header({ children: [new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: '4B5563' } }, children: [new TextRun({ text: `Xpert BOM Lifecycle    Case ${caseNo}`, font: DOCUMENT_FONT, bold: true, size: 18 }), new TextRun({ text: `                                      ${documentNo}`, font: DOCUMENT_FONT, size: 18 })] })] }) }
function documentFooter() { return new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: '第 ', font: DOCUMENT_FONT }), new TextRun({ children: [PageNumber.CURRENT], font: DOCUMENT_FONT }), new TextRun({ text: ' 页 / 共 ', font: DOCUMENT_FONT }), new TextRun({ children: [PageNumber.TOTAL_PAGES], font: DOCUMENT_FONT }), new TextRun({ text: ' 页', font: DOCUMENT_FONT })] })] }) }
function title(zh: string, en: string) { return new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 120, after: 220 }, children: [new TextRun({ text: zh, font: DOCUMENT_FONT, bold: true, size: 34 }), new TextRun({ text: en, break: 1, font: DOCUMENT_FONT, bold: true, size: 22, color: '4B5563' })] }) }
function sectionHeading(value: string) { return new Paragraph({ heading: HeadingLevel.HEADING_2, style: 'DocHeading', children: [new TextRun({ text: value, font: DOCUMENT_FONT })] }) }
function paragraph(value: string, options: { bold?: boolean; color?: string; size?: number } = {}) { return new Paragraph({ children: [new TextRun({ text: value || '—', font: DOCUMENT_FONT, ...options })] }) }
function bulletList(values: string[]) { return values.length ? values.map((value) => new Paragraph({ bullet: { level: 0 }, children: [new TextRun({ text: value, font: DOCUMENT_FONT })] })) : [paragraph('—')] }
function headerRow(values: string[]) { return new TableRow({ tableHeader: true, children: values.map((value) => cell(value, 1000, { bold: true, fill: 'E8EEF4', align: AlignmentType.CENTER })) }) }
function cell(value: string, width: number, options: { bold?: boolean; fill?: string; align?: (typeof AlignmentType)[keyof typeof AlignmentType] } = {}) { return new TableCell({ width: { size: width, type: WidthType.DXA }, shading: options.fill ? { fill: options.fill } : undefined, margins: { top: 60, bottom: 60, left: 70, right: 70 }, children: [new Paragraph({ alignment: options.align, children: [new TextRun({ text: value || '—', font: DOCUMENT_FONT, bold: options.bold, size: 17 })] })] }) }
function twoColumnFacts(facts: Array<[string, string]>) { const rows: TableRow[] = []; for (let index = 0; index < facts.length; index += 2) { const left = facts[index]; const right = facts[index + 1] ?? ['', '']; rows.push(new TableRow({ children: [cell(left[0], 1500, { bold: true, fill: 'F3F4F6' }), cell(left[1], 3500), cell(right[0], 1500, { bold: true, fill: 'F3F4F6' }), cell(right[1], 3500)] })) } return new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, borders: BORDERS, rows }) }
function requirementTable(data: FulfillmentWorkbench) { const rows = data.requirements.slice(0, 60).map((item, index) => new TableRow({ children: [cell(String(index + 1), 500), cell(item.requirementKey, 1800), cell(item.category, 1350), cell(renderValue(item.normalizedValue, item.unit), 3000), cell(item.riskLevel, 850), cell(item.evidence.length ? `可追溯 · ${item.evidence.length} 条证据` : '人工确认', 1700)] })); return new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, borders: BORDERS, rows: [headerRow(['序号', '需求项', '分类', '锁定值', '风险', '证据状态']), ...rows] }) }
function partyTable(snapshot: JsonObject, seller: string, buyer: string) { return new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, borders: BORDERS, rows: [headerRow(['出卖人 Seller', '买受人 Buyer']), new TableRow({ children: [cell(party(snapshot, 'seller', seller), 5000), cell(party(snapshot, 'buyer', buyer), 5000)] })] }) }
function party(snapshot: JsonObject, prefix: string, name: string) { return [name, `地址：${text(snapshot[`${prefix}Address`]) || '—'}`, `法定代表人/授权代表：${text(snapshot[`${prefix}Representative`]) || '—'}`, `开户行及账号：${text(snapshot[`${prefix}Bank`]) || '—'} ${text(snapshot[`${prefix}BankAccount`]) || ''}`, `税号：${text(snapshot[`${prefix}TaxNo`]) || '—'}`, `电话/邮箱：${text(snapshot[`${prefix}Phone`]) || '—'} / ${text(snapshot[`${prefix}Email`]) || '—'}`, '签字/盖章：                         日期：'].join('\n') }
function contractClauses(clauses: JsonObject[], snapshot: JsonObject) { const defaults = [
  ['质量要求与技术标准', text(snapshot['qualityTerms']) || '按合同技术附件、锁定需求基线、国家/行业适用标准执行。'],
  ['交货地点与运输', text(snapshot['deliveryTerms']) || '交货地点、运输方式及费用承担以双方确认的合同条款为准。'],
  ['包装、验收与异议', text(snapshot['acceptanceTerms']) || '包装应满足运输和存储要求；买受人应在约定期限内完成验收并书面提出异议。'],
  ['付款方式', text(snapshot['paymentTerms']) || '按双方确认的付款节点、票据和税率执行。'],
  ['质量保证', text(snapshot['warrantyTerms']) || '质量保证期及售后责任按合同附件执行。'],
  ['争议解决及其他', text(snapshot['disputeTerms']) || '争议应优先协商解决；未尽事宜由双方书面补充约定。']
]; const values = clauses.length ? clauses.map((item, index) => [text(item['title']) || `第${index + 2}条`, text(item['content']) || '—']) : defaults; return values.map(([heading, content], index) => paragraph(`${index + 2}. ${heading}：${content}`)) }
async function generated(document: Document, fileName: string): Promise<GeneratedFulfillmentDocument> { return { buffer: await Packer.toBuffer(document), fileName: safeFileName(fileName), mimeType: DOCX_MIME_TYPE } }
function safeFileName(value: string) { return value.replace(/[\\/:*?"<>|\u0000-\u001F]/g, '_').slice(0, 180) }
function object(value: unknown): JsonObject { return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : {} }
function arrayOfObjects(value: unknown): JsonObject[] { return Array.isArray(value) ? value.map(object) : [] }
function strings(value: unknown): string[] { return Array.isArray(value) ? value.map(text).filter(Boolean) : [] }
function text(value: unknown): string { return typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '' }
function number(value: unknown): number { return typeof value === 'number' && Number.isFinite(value) ? value : Number(value) || 0 }
function short(value: string) { return value.replace(/-/g, '').slice(0, 8).toUpperCase() }
function formatNumber(value: unknown) { return number(value).toLocaleString('zh-CN', { maximumFractionDigits: 4 }) }
function formatMoney(value: unknown) { return number(value).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }
function renderValue(value: JsonValue, unit: string | null) { const rendered = value && typeof value === 'object' ? JSON.stringify(value) : String(value ?? '—'); return `${rendered}${unit ? ` ${unit}` : ''}` }
function requirementSentence(item: FulfillmentWorkbench['requirements'][number]) { return `${item.requirementKey}：${renderValue(item.normalizedValue, item.unit)}（风险 ${item.riskLevel}）` }
