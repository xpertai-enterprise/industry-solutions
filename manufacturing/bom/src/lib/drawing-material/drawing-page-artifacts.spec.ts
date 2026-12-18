import sharp from 'sharp'
import {
  analyzeDrawingAssemblyPartsLayout,
  analyzeDrawingPageOrientation,
  createDrawingOrientationContactSheet,
  createDrawingUprightArtifacts,
  DRAWING_PAGE_CROPS
} from './drawing-page-artifacts'

describe('drawing page artifacts', () => {
  it('creates a fixed-size four-rotation contact sheet', async () => {
    const source = await sharp({
      create: { width: 120, height: 200, channels: 3, background: '#ffffff' }
    })
      .png()
      .toBuffer()
    const sheet = await createDrawingOrientationContactSheet(source)
    await expect(sharp(sheet).metadata()).resolves.toEqual(expect.objectContaining({ width: 1800, height: 1400 }))
  })

  it('physically rotates clockwise and creates canonical detail crops', async () => {
    const source = await sharp({
      create: { width: 120, height: 200, channels: 3, background: '#ffffff' }
    })
      .png()
      .toBuffer()
    const result = await createDrawingUprightArtifacts(source, 90)
    expect({ width: result.width, height: result.height }).toEqual({ width: 200, height: 120 })
    expect(result.crops.title.bounds).toEqual(DRAWING_PAGE_CROPS.title)
    await expect(sharp(result.crops.title.buffer).metadata()).resolves.toEqual(
      expect.objectContaining({ width: 260, height: 68 })
    )
    expect(result.crops.lead_parts.bounds).toEqual(DRAWING_PAGE_CROPS.lead_parts)
    await expect(sharp(result.crops.lead_parts.buffer).metadata()).resolves.toEqual(
      expect.objectContaining({ width: 496, height: 148 })
    )
    expect(result.crops.lead_parts_rows_1_3.bounds).toEqual(DRAWING_PAGE_CROPS.lead_parts_rows_1_3)
    expect(result.crops.lead_parts_rows_4_6.bounds).toEqual(DRAWING_PAGE_CROPS.lead_parts_rows_4_6)
    expect(result.crops.lead_wiring.bounds).toEqual(DRAWING_PAGE_CROPS.lead_wiring)
    await expect(sharp(result.crops.lead_wiring.buffer).metadata()).resolves.toEqual(
      expect.objectContaining({ width: 224, height: 88 })
    )
    expect(result.crops.geometry_section.bounds).toEqual(DRAWING_PAGE_CROPS.geometry_section)
    await expect(sharp(result.crops.geometry_section.buffer).metadata()).resolves.toEqual(
      expect.objectContaining({ width: 72, height: 117 })
    )
    expect(result.crops.assembly_parts_bottom.bounds).toEqual(DRAWING_PAGE_CROPS.assembly_parts_bottom)
    await expect(sharp(result.crops.assembly_parts_bottom.buffer).metadata()).resolves.toEqual(
      expect.objectContaining({ width: 160, height: 184 })
    )
    expect(result.crops.assembly_parts_right.bounds).toEqual(DRAWING_PAGE_CROPS.assembly_parts_right)
    await expect(sharp(result.crops.assembly_parts_right.buffer).metadata()).resolves.toEqual(
      expect.objectContaining({ width: 176, height: 212 })
    )
  })

  it('selects clockwise 90 for a counter-clockwise sideways engineering layout', async () => {
    const upright = await sharp({
      create: { width: 400, height: 250, channels: 3, background: '#ffffff' }
    })
      .composite([
        {
          input: Buffer.from(
            '<svg width="400" height="250" xmlns="http://www.w3.org/2000/svg"><g stroke="#111" stroke-width="3"><path d="M20 30H380M20 70H330M20 110H360M20 170H380M20 185H380M20 200H380M20 215H380M20 230H380"/></g></svg>'
          )
        }
      ])
      .png()
      .toBuffer()
    const sideways = await sharp(upright).rotate(270).png().toBuffer()
    const result = await analyzeDrawingPageOrientation(sideways)
    expect(result.recognitionRotation).toBe(90)
  })

  it('keeps an already-landscape engineering page upright when a denser top region weakly favors 180', async () => {
    const source = await sharp({
      create: { width: 600, height: 400, channels: 3, background: '#ffffff' }
    })
      .composite([
        {
          input: Buffer.from(
            '<svg width="600" height="400" xmlns="http://www.w3.org/2000/svg"><g stroke="#111" stroke-width="2"><path d="M20 20H580M20 35H560M20 50H590M20 65H550M20 80H580M20 95H540"/><path d="M350 300H580M350 330H580M350 360H580"/></g></svg>'
          )
        }
      ])
      .png()
      .toBuffer()

    const result = await analyzeDrawingPageOrientation(source)

    expect(result.recognitionRotation).toBe(0)
  })

  it('distinguishes stacked-left and single-right assembly quotation layouts by crop density', async () => {
    const stacked = await sharp({ create: { width: 1000, height: 700, channels: 3, background: '#ffffff' } })
      .composite([
        { input: Buffer.from('<svg width="1000" height="700" xmlns="http://www.w3.org/2000/svg"><g stroke="#111" stroke-width="4"><path d="M390 140H590M390 170H590M390 200H590M390 380H590M390 420H590M390 460H590M390 500H590"/></g></svg>') }
      ])
      .png()
      .toBuffer()
    const single = await sharp({ create: { width: 1000, height: 700, channels: 3, background: '#ffffff' } })
      .composite([
        { input: Buffer.from('<svg width="1000" height="700" xmlns="http://www.w3.org/2000/svg"><g stroke="#111" stroke-width="4"><path d="M530 320H730M530 350H730M530 380H730M530 410H730M530 440H730M530 470H730M530 500H730M530 530H730M530 560H730"/></g></svg>') }
      ])
      .png()
      .toBuffer()

    await expect(analyzeDrawingAssemblyPartsLayout(stacked)).resolves.toEqual(
      expect.objectContaining({ layout: 'stacked_left' })
    )
    await expect(analyzeDrawingAssemblyPartsLayout(single)).resolves.toEqual(
      expect.objectContaining({ layout: 'single_right' })
    )
  })
})
