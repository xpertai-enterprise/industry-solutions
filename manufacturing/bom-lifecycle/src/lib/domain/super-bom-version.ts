export type SuperBomUpgrade = 'minor' | 'major'
export interface SuperBomVersionNumber { id?: string; version: string; status: string; publishedAt?: unknown }

function parts(value: string): number[] | undefined {
  if (!/^\d+(\.\d+)*$/.test(value)) return undefined
  const numbers = value.split('.').map(Number)
  return numbers.every(Number.isSafeInteger) ? numbers : undefined
}

export function compareNumericVersions(left: string, right: string): number | undefined {
  const a = parts(left), b = parts(right)
  if (!a || !b) return undefined
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0) ? 1 : -1
  }
  return 0
}

export function highestPublishedSuperBomVersion(history: SuperBomVersionNumber[]): string | undefined {
  return history.filter(v => (v.status !== 'draft' || v.publishedAt) && parts(v.version))
    .reduce<string | undefined>((highest, v) => !highest || compareNumericVersions(v.version, highest) === 1 ? v.version : highest, undefined)
}

export function nextSuperBomVersion(history: SuperBomVersionNumber[], upgrade: SuperBomUpgrade = 'minor'): string {
  if (upgrade !== 'minor' && upgrade !== 'major') throw new Error('请选择常规修订或大版本升级')
  const highest = highestPublishedSuperBomVersion(history)
  const current = highest ? parts(highest)! : undefined
  let major = current ? current[0] + (upgrade === 'major' ? 1 : 0) : 1
  let minor = current && upgrade === 'minor' ? (current[1] ?? 0) + 1 : 0
  while (history.some(v => compareNumericVersions(v.version, `${major}.${minor}`) === 0)) {
    if (upgrade === 'major') major += 1
    else minor += 1
  }
  if (!Number.isSafeInteger(major) || !Number.isSafeInteger(minor)) throw new Error('版本号超过支持范围')
  return `${major}.${minor}`
}

/** Legacy API callers may supply a numeric version; all UI and Agent creation uses allocation. */
export function assertSuperBomVersion(value: string, history: SuperBomVersionNumber[]): string {
  const version = value.trim()
  if (!parts(version)) throw new Error('版本号必须为数字，请使用系统自动编号')
  if (history.some(v => compareNumericVersions(v.version, version) === 0)) throw new Error(`版本 ${version} 已存在`)
  const highest = highestPublishedSuperBomVersion(history)
  if (highest && compareNumericVersions(version, highest) !== 1) throw new Error(`新版本必须高于历史最高已发布版本 ${highest}，请调整为下一可用版本号`)
  return version
}

export function superBomNumbering(history: SuperBomVersionNumber[]) {
  return { highestPublished: highestPublishedSuperBomVersion(history) ?? null,
    minor: nextSuperBomVersion(history, 'minor'), major: nextSuperBomVersion(history, 'major') }
}
