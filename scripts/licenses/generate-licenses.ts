import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(import.meta.dirname, '../..');

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function packageLicense(packagePath, info) {
  const declared = typeof info.license === 'string'
    ? info.license
    : info.license?.type;
  if (declared) return declared;

  const licenseFile = fs.readdirSync(packagePath).find(name => (
    ['license', 'license.md', 'license.txt', 'copying', 'copying.md'].includes(name.toLowerCase())
  ));
  if (!licenseFile) return 'Unknown';

  const text = fs.readFileSync(path.join(packagePath, licenseFile), 'utf8').slice(0, 4096);
  const spdx = text.match(/SPDX-License-Identifier:\s*([^\s*]+)/i)?.[1];
  if (spdx) return spdx;
  if (/^\s*The MIT License(?:\s*\(MIT\))?/i.test(text)) return 'MIT';
  if (/^\s*Apache License\s*\n\s*Version 2\.0/i.test(text)) return 'Apache-2.0';
  return 'Unknown';
}

// 从应用清单出发，按实际安装位置追踪生产依赖。工作区包只提供依赖边，不作为第三方组件。
export function generateReport(workspace, project, app, label) {
  const packages = new Map();
  const visited = new Set();
  const manifests = new Set(['pnpm-lock.yaml']);
  const directory = path.join(workspace, app);

  function resolveDependency(parent, name) {
    for (let dir = parent; ; dir = path.dirname(dir)) {
      if (path.basename(dir) !== 'node_modules') {
        const file = path.join(dir, 'node_modules', name, 'package.json');
        if (fs.existsSync(file)) return path.dirname(fs.realpathSync(file));
      }
      if (dir === workspace || dir === path.dirname(dir)) return;
    }
  }

  function visit(directory) {
    if (visited.has(directory)) return;
    visited.add(directory);
    const file = path.join(directory, 'package.json');
    const pkg = readJson(file);
    const relative = path.relative(workspace, file).split(path.sep).join('/');
    if (relative.startsWith('../')) throw new Error('依赖位于工作区外，无法确认锁文件来源');
    if (!relative.includes('node_modules/')) {
      manifests.add(relative);
    } else {
      if (!pkg.name || !pkg.version) throw new Error(`依赖清单不完整 ${relative}`);
      packages.set(`${pkg.name}@${pkg.version}`, {
        name: pkg.name, version: pkg.version, license: packageLicense(directory, pkg),
        homepage: pkg.homepage || '',
        repository: typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url || '',
      });
    }
    const names = new Set([...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.optionalDependencies ?? {}),
      ...Object.keys(pkg.peerDependencies ?? {})]);
    for (const name of names) {
      const target = resolveDependency(directory, name);
      if (target) visit(target);
      else if (pkg.dependencies?.[name] && !pkg.optionalDependencies?.[name]) {
        throw new Error(`缺少依赖 ${pkg.name} → ${name}，请按锁文件安装工作区依赖`);
      }
    }
  }
  visit(directory);
  return {
    project, label, packageManager: 'pnpm',
    packageManifests: [...manifests].sort(),
    dependencies: [...packages.values()].sort((a, b) => a.name.localeCompare(b.name, 'en') || a.version.localeCompare(b.version, 'en')),
    directDependencies: Object.keys(readJson(path.join(directory, 'package.json')).dependencies ?? {}).sort(),
  };
}

function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function main() {
  const licensesDir = path.join(root, 'licenses');
  const frontend = generateReport(root, 'frontend', 'apps/ui', '咕咕 / 前端');
  const hostPath = path.join(licensesDir, 'web-host.json');
  const host = process.argv.includes('--frontend-only')
    ? readJson(hostPath)
    : generateReport(root, 'web-host', 'apps/web-host', '咕咕 / Node WebHost');
  const reports = [frontend, host];
  fs.mkdirSync(licensesDir, { recursive: true });
  for (const report of reports) writeJson(path.join(licensesDir, report.project + '.json'), report);
  const allPackages = new Map();
  for (const report of reports) {
    for (const dependency of report.dependencies) {
      allPackages.set(`${dependency.name}@${dependency.version}`, dependency);
    }
  }
  writeJson(path.join(licensesDir, 'manifest.json'), {
    projects: reports.map(({ project, label, packageManifests, dependencies }) => ({
      project, label, packageManifests, dependencyCount: dependencies.length,
    })),
    dependencies: [...allPackages.values()].sort((left, right) => left.name.localeCompare(right.name) || left.version.localeCompare(right.version)),
  });

  const markdown = [
    '# 第三方组件许可声明',
    '',
    '> 由 `corepack pnpm --filter @gugu/ui run licenses:generate` 按当前安装的前端和 WebHost 生产依赖生成。请勿手动修改。',
    '',
    ...reports.flatMap(report => [
      `## ${report.label}`,
      '',
      '| 组件 | 版本 | 许可 | 来源 |',
      '| --- | ---: | --- | --- |',
      ...report.dependencies.map(dependency => {
        const links = [dependency.homepage, dependency.repository].filter(Boolean).join(' · ');
        return `| ${dependency.name} | ${dependency.version} | ${dependency.license} | ${links} |`;
      }),
      '',
    ]),
  ].join('\n').trimEnd();
  fs.writeFileSync(path.join(licensesDir, 'THIRD-PARTY-NOTICES.md'), `${markdown}\n`);
  fs.mkdirSync(path.join(root, 'apps/ui/public'), { recursive: true });
  writeJson(path.join(root, 'apps/ui/public/licenses.json'), { projects: reports });
  console.log(`已生成 ${reports.length} 份许可报告，共 ${allPackages.size} 个不同版本的组件。`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) main();
