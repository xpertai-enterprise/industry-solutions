import {
  downloadFileDirectly,
  type DirectFileDownloadRuntime
} from './direct-file-download'

describe('downloadFileDirectly', () => {
  it('downloads a fetched blob with the exported file name and releases its object URL', async () => {
    const anchor = downloadAnchor()
    const release = jest.fn()
    const runtime: DirectFileDownloadRuntime = {
      fetchFile: jest.fn(async () => ({ ok: true, blob: async () => new Blob(['xlsx']) })),
      createObjectUrl: jest.fn(() => 'blob:quotation'),
      revokeObjectUrl: jest.fn(),
      createAnchor: jest.fn(() => anchor),
      scheduleRelease: jest.fn((callback) => {
        release.mockImplementation(callback)
      })
    }

    await downloadFileDirectly({ name: '报价单.xlsx', url: 'https://files.example/quotation.xlsx' }, runtime)

    expect(anchor).toMatchObject({
      href: 'blob:quotation',
      download: '报价单.xlsx',
      rel: 'noopener noreferrer',
      target: '_blank'
    })
    expect(anchor.click).toHaveBeenCalledTimes(1)
    expect(anchor.remove).toHaveBeenCalledTimes(1)
    release()
    expect(runtime.revokeObjectUrl).toHaveBeenCalledWith('blob:quotation')
  })

  it('falls back to the public file URL when blob fetching is unavailable', async () => {
    const anchor = downloadAnchor()
    const runtime: DirectFileDownloadRuntime = {
      fetchFile: jest.fn(async () => { throw new Error('cors') }),
      createObjectUrl: jest.fn(),
      revokeObjectUrl: jest.fn(),
      createAnchor: jest.fn(() => anchor),
      scheduleRelease: jest.fn()
    }

    await downloadFileDirectly({ name: 'quotation.xlsx', url: 'https://files.example/quotation.xlsx' }, runtime)

    expect(anchor.href).toBe('https://files.example/quotation.xlsx')
    expect(anchor.download).toBe('quotation.xlsx')
    expect(anchor.click).toHaveBeenCalledTimes(1)
    expect(runtime.scheduleRelease).not.toHaveBeenCalled()
  })
})

function downloadAnchor() {
  return {
    href: '',
    download: '',
    rel: '',
    target: '',
    click: jest.fn(),
    remove: jest.fn()
  }
}
