import { posix } from 'node:path'
import ts from 'typescript'

const domains = new Set([
  'admin', 'agent', 'auth', 'byok', 'calendar', 'clients', 'data-portability', 'feedback', 'files',
  'im', 'live', 'loopscope', 'mail', 'mcp', 'mind', 'notifications', 'onboarding', 'preferences',
  'projects', 'sandbox', 'scheduled-tasks', 'search', 'security-events', 'site', 'skills', 'sync',
  'terminals', 'undo', 'workspaces',
])

/** 只分析模块说明符，避免把注释、文档示例和运行时数据误判为依赖。 */
export function hostBoundaryErrors(file: string, source: string): string[] {
  const app = /^apps\/(desktop|web-host)\//u.exec(file)?.[1]
  const shared = /^packages\/[^/]+\/src\//u.test(file)
  if (!app && !shared) return []
  const errors = new Set<string>()
  const domain = /^apps\/(?:desktop\/src\/main|web-host\/src)\/modules\/([^/]+)\//u.exec(file)?.[1]
  if (domain && !domains.has(domain)) errors.add('请登记宿主领域并核对双端命名 ' + domain)
  function check(specifier: string) {
    const target = specifier.startsWith('.') ? posix.join(posix.dirname(file), specifier) : specifier
    const host = /^(?:apps\/|@gugu\/)(web-host|desktop)(?:\/|$)/u.exec(target)?.[1]
    // 日志对照测试加载两端真实脱敏适配器，生产入口始终禁止反向依赖。
    const parity = file === 'apps/desktop/tests/agent-log.test.ts' && [
      'apps/web-host/src/shared/log-files.js', 'apps/web-host/src/modules/agent/run/diagnostics.js',
    ].includes(target)
    if (host && host !== app && !parity) errors.add('跨宿主依赖 ' + specifier)
    if (shared && /^(?:electron|fastify|@fastify)(?:\/|$)/u.test(target)) errors.add('共享实现依赖宿主框架 ' + specifier)
    if (app && /^(?:#core-source|(?:packages|@gugu)\/core\/(?:src|dist))(?:\/|$)/u.test(target))
      errors.add('绕过 Core 公开接口 ' + specifier)
  }
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest)
  function visit(node: ts.Node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier)) check(node.moduleSpecifier.text)
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteralLike(node.argument.literal)) {
      check(node.argument.literal.text)
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression
      const arg = node.arguments[0]
      if (arg && ts.isStringLiteralLike(arg) && (callee.kind === ts.SyntaxKind.ImportKeyword
        || (ts.isIdentifier(callee) && callee.text === 'require')
        || (ts.isPropertyAccessExpression(callee) && callee.name.text === 'resolve'))) check(arg.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(tree)
  return [...errors]
}
