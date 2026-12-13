import { access, readFile } from 'node:fs/promises'

const root = new URL('../', import.meta.url)
const files = [
  'assets/NotoSansSC-VariableFont_wght.ttf',
  'assets/OFL.txt',
]

await Promise.all(files.map(file => access(new URL(file, root))))
const manifest = JSON.parse(await readFile(new URL('package.json', root), 'utf8'))
for (const target of Object.values(manifest.exports).flatMap(value =>
  typeof value === 'string' ? [value] : Object.values(value).filter(item => typeof item === 'string'))) {
  await access(new URL(target, root))
}
process.stdout.write('@gugu/charts 产物检查通过\n')
