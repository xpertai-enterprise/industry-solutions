import {
  downloadWorkspaceFile,
  type WorkspaceFileDownloadRuntime
} from './workspace-file-download'

describe('downloadWorkspaceFile', () => {
  it('downloads an authorized response as a named blob', async () => {
    const anchor = downloadAnchor()
    const release = jest.fn()
    const runtime: WorkspaceFileDownloadRuntime = {
      fetchFile: jest.fn(async () => ({ ok: true, blob: async () => new Blob(['xlsx']) })),
      createObjectUrl: jest.fn(() => 'blob:quotation'),
      revokeObjectUrl: jest.fn(),
      createAnchor: jest.fn(() => anchor),
      scheduleRelease: jest.fn((callback) => release.mockImplementation(callback))
    }

    await downloadWorkspaceFile(
      { url: 'https://xpert.test/api/workspace-files/content/session/grant/quote.xlsx', fileName: '正式报价.xlsx' },
      runtime
    )

    expect(anchor).toMatchObject({
      href: 'blob:quotation',
      download: '正式报价.xlsx',
      rel: 'noopener noreferrer',
      target: '_blank'
    })
    expect(anchor.click).toHaveBeenCalledTimes(1)
    expect(anchor.remove).toHaveBeenCalledTimes(1)
    release()
    expect(runtime.revokeObjectUrl).toHaveBeenCalledWith('blob:quotation')
  })

  it('falls back to a top-level authorized URL when iframe fetch returns 401', async () => {
    const anchor = downloadAnchor()
    const runtime: WorkspaceFileDownloadRuntime = {
      fetchFile: jest.fn(async () => ({ ok: false, blob: async () => new Blob() })),
      createObjectUrl: jest.fn(),
      revokeObjectUrl: jest.fn(),
      createAnchor: jest.fn(() => anchor),
      scheduleRelease: jest.fn()
    }
    const url = 'https://xpert.test/api/workspace-files/content/session/grant/quote.xlsx'

    await downloadWorkspaceFile({ url, fileName: '正式报价.xlsx' }, runtime)

    expect(anchor).toMatchObject({
      href: url,
      download: '正式报价.xlsx',
      rel: 'noopener noreferrer',
      target: '_blank'
    })
    expect(anchor.click).toHaveBeenCalledTimes(1)
    expect(runtime.createObjectUrl).not.toHaveBeenCalled()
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
