import { actionMessage } from './action-result'

describe('actionMessage', () => {
  it('selects the localized backend action error', () => {
    const result = {
      success: false,
      message: {
        en_US: "No published Super BOM matches Case product family 'MOTOR2.0'",
        zh_Hans: "没有已发布的超级 BOM 匹配 Case 产品族 'MOTOR2.0'"
      }
    }

    expect(actionMessage(result, 'zh-Hans')).toBe("没有已发布的超级 BOM 匹配 Case 产品族 'MOTOR2.0'")
    expect(actionMessage(result, 'en-US')).toBe("No published Super BOM matches Case product family 'MOTOR2.0'")
  })

  it('falls back to the available backend message', () => {
    expect(actionMessage({ success: false, message: { en_US: 'Version mismatch' } }, 'zh-Hans')).toBe('Version mismatch')
    expect(actionMessage({ success: false, message: 'Request timed out' }, 'en-US')).toBe('Request timed out')
  })
})
