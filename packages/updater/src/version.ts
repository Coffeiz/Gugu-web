// 与产品发版规则一致，预发布仅接受 beta.N 和 rc.N。
const pattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(beta|rc)\.(0|[1-9]\d*))?$/

export function isProductVersion(value: unknown): value is string {
  return typeof value === 'string' && pattern.test(value)
}

function parts(version: string) {
  const match = pattern.exec(version)
  if (!match) throw Error('无效的产品版本')
  const [, major, minor, patch, stage, revision] = match
  return [major!, minor!, patch!, stage === 'beta' ? '0' : stage === 'rc' ? '1' : '2', revision ?? '0'].map(BigInt)
}

export function compareVersions(left: string, right: string): number {
  const other = parts(right)
  for (const [i, value] of parts(left).entries()) {
    if (value !== other[i]) return value > other[i]! ? 1 : -1
  }
  return 0
}

export function releaseChannel(version: string): 'stable' | 'beta' {
  if (!isProductVersion(version)) throw Error('无效的产品版本')
  return version.includes('-') ? 'beta' : 'stable'
}
