import { notifySuccessfulAction } from './action-feedback'

describe('drawing material action feedback', () => {
  it('shows the localized success message returned by the host', () => {
    const notify = jest.fn()

    const message = notifySuccessfulAction(
      {
        success: true,
        message: {
          en_US: 'Drawing registry draft is valid',
          zh_Hans: '物料画像草稿校验通过'
        }
      },
      'zh-Hans',
      notify
    )

    expect(message).toBe('物料画像草稿校验通过')
    expect(notify).toHaveBeenCalledWith('物料画像草稿校验通过')
  })

  it('falls back to English and ignores unsuccessful or empty responses', () => {
    const notify = jest.fn()

    expect(
      notifySuccessfulAction(
        { success: true, message: { en_US: 'Registry updated' } },
        'zh-Hans',
        notify
      )
    ).toBe('Registry updated')
    expect(notifySuccessfulAction({ success: false, message: 'Failed' }, 'en-US', notify)).toBeUndefined()
    expect(notifySuccessfulAction({ success: true }, 'en-US', notify)).toBeUndefined()
    expect(notify).toHaveBeenCalledTimes(1)
  })
})
