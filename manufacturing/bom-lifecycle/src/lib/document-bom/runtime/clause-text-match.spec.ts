import { matchClauseText } from './clause-text-match'

it('distinguishes exact, separated, partial and absent text without changing values', () => {
  const text = '备注：汽车电动机颜色为 灰色。额定功率为 15 kW。'
  expect(matchClauseText(text, '颜色为 灰色').status).toBe('exact')
  expect(matchClauseText(text, '灰色 / 汽车电动机 / １５／ＫＷ').status).toBe('keywords')
  expect(matchClauseText(text, '颜色 / 蓝色')).toMatchObject({ status: 'partial', matchedKeywords: ['颜色'], unmatchedKeywords: ['蓝色'] })
  expect(matchClauseText(text, '液冷系统').status).toBe('unmatched')
  expect(matchClauseText(text, '。。。').status).toBe('unmatched')
})

it('uses all keywords to classify the result even when the compact record is truncated', () => {
  const words = Array.from({ length: 40 }, (_, i) => `term${i}`)
  expect(matchClauseText(words.join(' '), words.join('/')).matchedKeywords).toHaveLength(32)
  expect(matchClauseText(words.join(' '), [...words, 'absent'].join('/'))).toMatchObject({ status: 'partial', keywordCount: 41, unmatchedKeywords: ['absent'] })
})
