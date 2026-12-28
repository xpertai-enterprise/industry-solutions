import { installReadableStreamAsyncIteratorPolyfill } from './readable-stream-async-iterator'
import { OfficeSourcePreview } from './OfficeSourcePreview'
import { PdfSourcePreview } from './PdfSourcePreview'

installReadableStreamAsyncIteratorPolyfill()
window.BomLifecycleSourcePreview = { PdfSourcePreview, OfficeSourcePreview }
