import { safeEmbeddedImageSrc } from './embedded-image'

const jpegBase64 = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQcHBwgJCgoICAoICggICQ0KCgsLDQsNCw0LDQ8ODg8PDw8PDw8PDw=='
const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const gifBase64 = 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
const webpBase64 = 'UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA=='
const bmpBase64 = 'Qk32BAAAAAAAADoAAAA2AAAAAQAAAAAAAAAAAAAAABAgAAABAAAADAAAAASAAAACAAAA'

describe('embedded image sanitizer', () => {
  it('keeps explicit raster data URLs and blob URLs', () => {
    expect(safeEmbeddedImageSrc(`data:image/jpeg;base64,${jpegBase64}`)).toBe(`data:image/jpeg;base64,${jpegBase64}`)
    expect(safeEmbeddedImageSrc(`data:image/png;base64,${pngBase64}`)).toBe(`data:image/png;base64,${pngBase64}`)
    expect(safeEmbeddedImageSrc('blob:https://host/abc')).toBe('blob:https://host/abc')
  })
  it('rewrites docx-preview octet-stream payloads after sniffing real image magic bytes', () => {
    expect(safeEmbeddedImageSrc(`data:application/octet-stream;base64,${jpegBase64}`)).toBe(`data:image/jpeg;base64,${jpegBase64}`)
    expect(safeEmbeddedImageSrc(`data:application/octet-stream;base64,${pngBase64}`)).toBe(`data:image/png;base64,${pngBase64}`)
    expect(safeEmbeddedImageSrc(`data:application/octet-stream;base64,${gifBase64}`)).toBe(`data:image/gif;base64,${gifBase64}`)
    expect(safeEmbeddedImageSrc(`data:application/octet-stream;base64,${webpBase64}`)).toBe(`data:image/webp;base64,${webpBase64}`)
    expect(safeEmbeddedImageSrc(`data:application/octet-stream;base64,${bmpBase64}`)).toBe(`data:image/bmp;base64,${bmpBase64}`)
  })
  it('strips non-image payloads, scripts, unknown binaries and broken input', () => {
    expect(safeEmbeddedImageSrc('data:text/html;base64,PHNjcmlwdD48L3NjcmlwdD4=')).toBeNull()
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>').toString('base64')
    expect(safeEmbeddedImageSrc(`data:application/octet-stream;base64,${svg}`)).toBeNull()
    expect(safeEmbeddedImageSrc(`data:application/octet-stream;base64,${Buffer.from('not an image at all').toString('base64')}`)).toBeNull()
    expect(safeEmbeddedImageSrc('data:application/octet-stream;base64,!!!not base64!!!')).toBeNull()
    expect(safeEmbeddedImageSrc('javascript:alert(1)')).toBeNull()
    expect(safeEmbeddedImageSrc('')).toBeNull()
    expect(safeEmbeddedImageSrc(null)).toBeNull()
    expect(safeEmbeddedImageSrc(undefined)).toBeNull()
  })
})
