import { Injectable } from '@nestjs/common'
import type {
  DrawingSourceAdapter,
  DrawingSourceDescriptor,
  DrawingSourcePreparation
} from './drawing-material.types'

@Injectable()
export class PdfDrawingSourceAdapter implements DrawingSourceAdapter {
  supports(input: DrawingSourceDescriptor): boolean {
    return input.format === 'pdf'
  }

  async prepare(_input: DrawingSourceDescriptor): Promise<DrawingSourcePreparation> {
    return { status: 'ready', locatorCapabilities: ['page', 'normalizedBox'] }
  }
}

@Injectable()
export class CadDrawingSourceAdapter implements DrawingSourceAdapter {
  supports(input: DrawingSourceDescriptor): boolean {
    return input.format === 'dxf' || input.format === 'dwg'
  }

  async prepare(input: DrawingSourceDescriptor): Promise<DrawingSourcePreparation> {
    return {
      status: 'unsupported',
      reasonCode: `${input.format}_parsing_not_available_in_v1`,
      locatorCapabilities: ['sheet', 'layer', 'entityHandle']
    }
  }
}
