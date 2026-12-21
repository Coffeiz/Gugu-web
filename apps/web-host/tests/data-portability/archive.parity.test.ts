import assert from 'node:assert/strict'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import {openPortableArchive} from '../../../../packages/core/src/data-portability/archive-reader-node.js'
import { writePortableArchive } from '../helpers/portable-archive.js'

test('分块归档读取验证context/密钥/布局，并在跨1MiB边界只输出认证明文', async()=>{
 const temporary=await mkdtemp(join(tmpdir(),'gugu-archive-reader-'))
 try{
  const path=join(temporary,'synthetic.gupa'),context='data-portability:synthetic-owner:synthetic-job'
  const plain=Buffer.from(Array.from({length:2*1024*1024+17},(_,i)=>i%251))
  await writePortableArchive(path,context,plain)
  const encrypted=await readFile(path),source={size:encrypted.length,readAt:async(offset:number,length:number)=>encrypted.subarray(offset,offset+length)}
  const reader=await openPortableArchive(source,'synthetic-secret',context)
  assert.equal(reader.plaintextSize,2*1024*1024+17)
  const chunks:Buffer[]=[];for await(const chunk of reader.stream(1024*1024-3,12))chunks.push(Buffer.from(chunk))
  assert.deepEqual(Buffer.concat(chunks),Buffer.from(Array.from({length:12},(_,i)=>(1024*1024-3+i)%251)))
  await assert.rejects(openPortableArchive(source,'wrong-secret',context))
  await assert.rejects(openPortableArchive(source,'synthetic-secret','wrong-context'))
  encrypted[124]=encrypted[124]!^1
  const broken=await openPortableArchive(source,'synthetic-secret',context)
  await assert.rejects(async()=>{for await(const _ of broken.stream(0,1)){void _}})
 }finally{await rm(temporary,{recursive:true,force:true})}
})
