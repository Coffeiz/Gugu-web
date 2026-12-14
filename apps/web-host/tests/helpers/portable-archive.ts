import { writeFile } from 'node:fs/promises'
import { encryptDataImportUpload } from '../../../../packages/core/src/data-portability/archive-writer-node.js'

/** 与正式上传相同的分块加密格式，使用隔离的合成测试密钥。 */
export async function writePortableArchive(path: string, context: string, plain: Uint8Array) {
  const stats = { plaintextSize: 0, archiveSha256: null }
  const input = (async function* () { yield plain })()
  await writeFile(path, encryptDataImportUpload(input, 'synthetic-secret', context, stats))
}
