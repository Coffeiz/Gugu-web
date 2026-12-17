import { readdirSync, mkdirSync, copyFileSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'

const [source, destination] = process.argv.slice(2)
if (!source || !destination) throw Error('Expected source and destination directories')
mkdirSync(destination, { recursive: true })
const archives = readdirSync(source).filter(file => /^desktop-electron-(Windows|macOS)-[A-Za-z0-9]+\.tar$/.test(file))
if (archives.length !== 2) throw Error('Expected verified Windows and macOS installer archives')
for (const archive of archives) {
  const directory = mkdtempSync(join(tmpdir(), 'gugu-release-'))
  const entries = execFileSync('tar', ['-tf', join(source, archive)], { encoding: 'utf8' }).split('\n')
  if (entries.some(entry => entry.startsWith('/') || entry.split('/').includes('..')))
    throw Error('Invalid installer archive path')
  execFileSync('tar', ['-xf', join(source, archive), '-C', directory])
  const files = readdirSync(directory).filter(file => /^gugu-desktop-.*\.(exe|dmg|zip|blockmap)$/.test(file))
  if (!files.some(file => archive.includes('Windows') ? file.endsWith('.exe') : file.endsWith('.dmg')))
    throw Error('Missing platform installer')
  for (const file of files) copyFileSync(join(directory, file), join(destination, file))
}
