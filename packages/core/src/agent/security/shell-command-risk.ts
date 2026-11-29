export type ShellCommandRisk = 'safe' | 'write' | 'dangerous'

const dangerous = /(^|[;&|()\n])\s*(rm|mv|chmod|chown|kill|pkill|dd|mkfs|shutdown|reboot)\b|\b(git\s+(reset|clean)|sudo|doas|curl|wget)\b|(?:>|>>|\$\(|`)|\b(?:drop|delete|truncate)\b/iu
const executablePath = String.raw`(?:(?:"[^"\r\n]*[\\/])|(?:(?:[A-Za-z]:)?(?:[\\/][^\s;&|()]+)*[\\/]))?`
const interpreters = String.raw`(?:python(?:\d+(?:\.\d+)*)?|node|nodejs|deno|bun|ruby|perl|php|lua|bash|dash|zsh|sh|pytest|npm|pnpm|npx|yarn|make|cmake|just|source|eval|exec)(?:\.exe)?`
const scriptPath = String.raw`(?:"[^"\r\n]+\.(?:py|js|mjs|cjs|sh|rb|pl|php|lua)"|'[^'\r\n]+\.(?:py|js|mjs|cjs|sh|rb|pl|php|lua)'|(?:\.{1,2}[\\/]|(?:[A-Za-z]:)?[\\/])[^\s;&|()]+\.(?:py|js|mjs|cjs|sh|rb|pl|php|lua))`
const codeExecution = new RegExp(String.raw`(?:^|[;&|()\n])\s*${executablePath}${interpreters}\b|(?:^|[;&|()\n])\s*${scriptPath}(?:\s|$)`, 'iu')
const runtimeVersionQuery = /^(?:python(?:\d+(?:\.\d+)*)?|node(?:js)?|deno|bun|ruby|perl|php|lua)\s+(?:--version|-V)$/iu
const write = /(^|[;&|()\n])\s*(mkdir|touch|cp|python|pytest|npm|pnpm|git)\b/iu

function unwrapWindowsCommand(command: string): string {
  let text = command.trim()
  const wrapper = /^cmd(?:\.exe)?\s+(?:(?:\/d|\/q|\/v:on)\s+)*\/c\s+(?:"([\s\S]*)"|([\s\S]*))$/iu
  for (let depth = 0; depth < 3; depth++) {
    const match = wrapper.exec(text)
    if (!match) break
    text = (match[1] ?? match[2] ?? '').trim()
  }
  return text
}

/** 按整条命令分类，供 Host 在授权与执行前统一应用风险门。 */
export function classifyShellCommandRisk(command: string): ShellCommandRisk {
  const text = unwrapWindowsCommand(command)
  if (!text) return 'safe'
  // 仅精确的运行时版本查询视为无副作用；拼接其他命令后仍按完整命令分类。
  if (runtimeVersionQuery.test(text)) return 'safe'
  // 不静态解释脚本正文；解释器、包脚本和构建工具一律进入危险命令确认门。
  if (dangerous.test(text) || codeExecution.test(text)) return 'dangerous'
  if (write.test(text)) return 'write'
  return 'safe'
}
