import config from './feature-progress.preview.config.mjs'

// A small deterministic two-page PDF, containing only neutral automotive test data.
const content = 'BT /F1 18 Tf 40 720 Td (Automotive motor specification) Tj 0 -620 Td (AUTO-MOTOR-001 evidence) Tj ET'
const objects = [
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
  ...[1, 2].map(() => '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>'),
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  `<< /Length ${content.length} >>\nstream\n${content}\nendstream`
]
let pdf = '%PDF-1.4\n'; const offsets = [0]
objects.forEach((object, index) => { offsets.push(pdf.length); pdf += `${index + 1} 0 obj\n${object}\nendobj\n` })
const xref = pdf.length
pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
const source = config.state.item.sources[0]
source.originalFile = { fileKey: 'auto-scroll.pdf', revision: 'R1' }
for (const feature of config.state.item.products[0].features) {
  feature.evidence = { sourceId: source.id, page: 1, originalPage: 1, excerpt: { zh_Hans: 'AUTO-MOTOR-001 evidence', en_US: 'AUTO-MOTOR-001 evidence' } }
}
const handle = config.handleRequest
config.handleRequest = (message, context) => message.type === 'requestFileAccess'
  ? { url: `data:application/pdf;base64,${Buffer.from(pdf).toString('base64')}`, fileName: 'auto-scroll.pdf', mimeType: 'application/pdf' }
  : handle(message, context)
export default config
