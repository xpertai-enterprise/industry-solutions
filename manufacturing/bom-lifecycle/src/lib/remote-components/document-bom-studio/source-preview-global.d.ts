import type { OfficeSourcePreview } from './OfficeSourcePreview'
import type { PdfSourcePreview } from './PdfSourcePreview'

declare global {
  interface Window {
    BomLifecycleSourcePreview?: {
      PdfSourcePreview: typeof PdfSourcePreview
      OfficeSourcePreview: typeof OfficeSourcePreview
    }
  }
}

export {}
