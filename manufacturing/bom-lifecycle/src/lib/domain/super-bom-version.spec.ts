import { assertSuperBomVersion, nextSuperBomVersion, compareNumericVersions } from './super-bom-version'

describe('Super BOM version allocation', () => {
  const history = [{ version: '2.2', status: 'superseded' }, { version: '2.1', status: 'published' }, { version: '3.0', status: 'draft' }]
  it('uses the highest historical release and does not let a future draft block minor releases', () => {
    expect(nextSuperBomVersion(history, 'minor')).toBe('2.3')
    expect(nextSuperBomVersion(history, 'major')).toBe('4.0')
    expect(nextSuperBomVersion([], 'minor')).toBe('1.0')
  })
  it('skips equivalent occupied numbers and compares numeric segments', () => {
    expect(compareNumericVersions('2.10', '2.9')).toBe(1)
    expect(compareNumericVersions('2.2.0', '2.2')).toBe(0)
    expect(nextSuperBomVersion([...history, { version: '2.3.0', status: 'draft' }])).toBe('2.4')
  })
  it('blocks duplicate, descending and nonnumeric draft numbers', () => {
    expect(() => assertSuperBomVersion('2.1', history)).toThrow()
    expect(() => assertSuperBomVersion('2.0', history)).toThrow('2.2')
    expect(() => assertSuperBomVersion('evo-request', history)).toThrow('自动编号')
    expect(assertSuperBomVersion('2.3', history)).toBe('2.3')
  })
  it('retains historical labels without using them as numeric releases', () => {
    expect(nextSuperBomVersion([{ version: 'evo-legacy', status: 'published' }, ...history])).toBe('2.3')
    expect(compareNumericVersions('A', '2.0')).toBeUndefined()
  })
})
