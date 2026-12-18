import { BomAutonomousDrawingMaterialMiddleware } from './autonomous-drawing-material.middleware'

describe('BomAutonomousDrawingMaterialMiddleware', () => {
  it('exposes the autonomous tools and existing Drawing Material view feature without injecting a prompt', () => {
    const middleware = new BomAutonomousDrawingMaterialMiddleware({} as never, {} as never)
    expect(middleware.meta.features).toEqual(['bom_autonomous_drawing_material', 'bom_drawing_material'])

    const runtime = middleware.createMiddleware({}, {
      xpertId: 'xpert-1',
      conversationId: 'conversation-1',
      runtime: { capabilities: { require: jest.fn() } }
    } as never)
    expect(runtime).toMatchObject({ name: 'BomAutonomousDrawingMaterialMiddleware' })
    expect(runtime).not.toHaveProperty('systemPrompt')
    expect(runtime).not.toHaveProperty('beforeAgent')
  })
})
