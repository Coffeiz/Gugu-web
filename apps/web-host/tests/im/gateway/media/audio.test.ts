import {createHash} from 'node:crypto'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {mkdtemp,readdir,rm,writeFile,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {prepareSilk} from '@gugu/gateway/media'
import {createImAudioProcessor} from '@gugu/gateway/media'

const run=promisify(execFile)
function pcm(seconds=.25,rate=8000){
 const samples=Math.round(seconds*rate),bytes=Buffer.alloc(44+samples*2)
 bytes.write('RIFF');bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8)
 bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22)
 bytes.writeUInt32LE(rate,24);bytes.writeUInt32LE(rate*2,28);bytes.writeUInt16LE(2,32);bytes.writeUInt16LE(16,34)
 bytes.write('data',36);bytes.writeUInt32LE(samples*2,40)
 for(let i=0;i<samples;i++)bytes.writeInt16LE(Math.round(Math.sin(i*440*2*Math.PI/rate)*4000),44+i*2)
 return bytes
}
async function fixture(fn:(root:string)=>Promise<void>){
 const root=await mkdtemp(join(tmpdir(),'gugu-audio-test-'))
 try{await fn(root)}finally{await rm(root,{recursive:true,force:true})}
}
const signal=()=>new AbortController().signal
const silkWorker=fileURLToPath(new URL('../../../../../../packages/gateway/dist/runtime/media/silk-worker.js',import.meta.url))

// 四种采样率的 1 秒合成信号。参考实现 pilk 0.2.4 独立编码、解码至 24 kHz，
// 按每三帧 (a,b,c) 加权为 (2a+b)/3 和 (b+2c)/3，取整后保存 16 kHz 小端 PCM 摘要。
const samples: Record<string, { silk: string; pcm16kSha256: string }> =
 JSON.parse(await readFile(new URL('./silk.json',import.meta.url),'utf8'))

function assertSilkWav(actual:Uint8Array|null,expectedSha256:string){
 assert.ok(actual)
 const wav=Buffer.from(actual)
 assert.equal(wav.subarray(0,4).toString(),'RIFF')
 assert.equal(Buffer.from(wav).readUInt32LE(4),wav.length-8)
 assert.equal(wav.subarray(8,12).toString(),'WAVE')
 assert.equal(Buffer.from(wav).readUInt16LE(20),1)
 assert.equal(Buffer.from(wav).readUInt16LE(22),1)
 assert.equal(Buffer.from(wav).readUInt32LE(24),16000)
 assert.equal(Buffer.from(wav).readUInt16LE(34),16)
 assert.equal(wav.subarray(36,40).toString(),'data')
 assert.equal(Buffer.from(wav).readUInt32LE(40),wav.length-44)
 assert.equal(wav.length-44,32000)
 assert.equal(createHash('sha256').update(wav.subarray(44)).digest('hex'),expectedSha256)
}

test('真实WAV探测保留毫秒精度，转码得到16k单声道PCM且全部临时目录清理',async()=>fixture(async root=>{
 const audio=createImAudioProcessor({temporaryRoot:root})
 assert.equal(await audio.probeAudioDuration(pcm(.257),'../../private.wav',signal()),.257)
 const converted=await audio.toWav(pcm(),signal())
 assert.ok(converted)
 assert.equal(Buffer.from(converted).subarray(0,4).toString(),'RIFF')
 assert.equal(await audio.probeAudioDuration(converted,'wav',signal()),.25)
 const bytes=Buffer.from(converted),fmt=bytes.indexOf(Buffer.from('fmt '))+8
 assert.equal(bytes.readUInt16LE(fmt),1);assert.equal(bytes.readUInt16LE(fmt+2),1)
 assert.equal(bytes.readUInt32LE(fmt+4),16000);assert.equal(bytes.readUInt16LE(fmt+14),16)
 assert.deepEqual(await readdir(root),[])
}))

test('真实OGG输入经过固定解码器转换为有效WAV',async()=>fixture(async root=>{
 const input=join(root,'synthetic.wav'),output=join(root,'synthetic.ogg')
 await writeFile(input,pcm())
 await run('ffmpeg',['-nostdin','-hide_banner','-loglevel','error','-i',input,'-ac','2','-strict','experimental','-c:a','vorbis',output],{windowsHide:true,timeout:30_000})
 const audio=createImAudioProcessor({temporaryRoot:root})
 const converted=await audio.toWav(await readFile(output),signal())
 assert.ok(converted)
 // Vorbis存在编解码填充；以同一真实解码器结果为基准，不能把原PCM时长当作精确输出。
 const reference=await run('ffmpeg',['-nostdin','-hide_banner','-loglevel','error','-i',output,'-map','0:a:0','-vn','-sn','-dn','-ac','1','-ar','16000','-c:a','pcm_s16le','-f','wav','pipe:1'],{windowsHide:true,timeout:30_000,encoding:'buffer'})
 // 管道 WAV 的长度字段为未知值；生产输出会补齐这两个字段。
 const expected=Buffer.from(reference.stdout)
 expected.writeUInt32LE(expected.length-8,4)
 const dataOffset=expected.indexOf(Buffer.from('data'),12)
 assert.ok(dataOffset>=12)
 expected.writeUInt32LE(expected.length-dataOffset-8,dataOffset+4)
 assert.deepEqual(Buffer.from(converted),expected)
 assert.equal(await audio.probeAudioDuration(converted,'wav',signal()),await audio.probeAudioDuration(reference.stdout,'wav',signal()))
 assert.deepEqual((await readdir(root)).sort(),['synthetic.ogg','synthetic.wav'])
}))

test('损坏音频、无数据SILK及协议playlist不解码，不信任扩展名也不创建遗留文件',async()=>fixture(async root=>{
 const audio=createImAudioProcessor({temporaryRoot:root})
 for(const value of ['#!SILK_V3secret','#EXTM3U\nhttps://example.invalid/private','ffconcat version 1.0\nfile /private/data','RIFFbrokenWAVEprivate']){
  const raw=Buffer.from(value)
  assert.equal(await audio.toWav(raw,signal()),null)
  assert.equal(await audio.probeAudioDuration(raw,'wav',signal()),null)
 }
 assert.deepEqual(await readdir(root),[])
}))

test('输入和输出上限拒绝处理或截断WAV，缺失工具返回null且不泄露路径',async()=>fixture(async root=>{
 assert.equal(await createImAudioProcessor({temporaryRoot:root,maxInputBytes:44}).toWav(pcm(),signal()),null)
 assert.equal(await createImAudioProcessor({temporaryRoot:root,maxOutputBytes:44}).toWav(pcm(),signal()),null)
 const missing=createImAudioProcessor({temporaryRoot:root,ffmpegPath:join(root,'absent-private-tool'),ffprobePath:join(root,'absent-private-tool')})
 assert.equal(await missing.toWav(pcm(),signal()),null)
 assert.equal(await missing.probeAudioDuration(pcm(),'wav',signal()),null)
 assert.deepEqual(await readdir(root),[])
 assert.throws(()=>createImAudioProcessor({maxConcurrent:0}),/配置无效/)
}))

test('进程超时等待关闭并清理，下一次请求可以正常使用资源',async()=>fixture(async root=>{
 assert.equal(await createImAudioProcessor({temporaryRoot:root,transcodeTimeoutMs:1}).toWav(pcm(),signal()),null)
 assert.equal(await createImAudioProcessor({temporaryRoot:root,probeTimeoutMs:1}).probeAudioDuration(pcm(),'wav',signal()),null)
 assert.deepEqual(await readdir(root),[])
 assert.ok(await createImAudioProcessor({temporaryRoot:root}).toWav(pcm(),signal()))
}))

test('取消不暴露调用者原因、排空进程和目录，并发容量恢复',async()=>fixture(async root=>{
 const audio=createImAudioProcessor({temporaryRoot:root,maxConcurrent:1})
 const controller=new AbortController()
 const first=audio.toWav(pcm(60,16000),controller.signal)
 assert.equal(await audio.toWav(pcm(),signal()),null)
 setTimeout(()=>controller.abort(new Error('private-credential')),10)
 await assert.rejects(first,error=>error instanceof DOMException&&error.name==='AbortError'&&error.message==='IM 音频处理已取消')
 assert.deepEqual(await readdir(root),[])
 assert.ok(await audio.toWav(pcm(),signal()))
 const pre=new AbortController();pre.abort('private-credential')
 await assert.rejects(audio.toWav(pcm(),pre.signal),{name:'AbortError',message:'IM 音频处理已取消'})
}))

test('输入准入后复制字节，调用者修改不能改变已验证音频',async()=>fixture(async root=>{
 const audio=createImAudioProcessor({temporaryRoot:root}),raw=pcm()
 const pending=audio.toWav(raw,signal());raw.fill(0)
 assert.ok(await pending);assert.deepEqual(await readdir(root),[])
}))

test('SILK帧边界拒绝截断、超大长度、零包、非法结束和预测PCM超限，不把输入当作路径',async()=>fixture(async root=>{
 const packet=Buffer.concat([Buffer.from([1,0,1]),Buffer.from([1,0,2])]),header=Buffer.from('\x02#!SILK_V3')
 const valid=Buffer.concat([header,packet])
 assert.ok(prepareSilk(valid,64*1024*1024))
 for(const bytes of [Buffer.concat([header,Buffer.from([255,127,1])]),Buffer.concat([header,packet,Buffer.from([1])]),
  Buffer.concat([header,packet,Buffer.from([255,255,1])]),Buffer.concat([header,Buffer.from([0,0])]),Buffer.concat([header,Buffer.from([1,0])])]){
  assert.equal(prepareSilk(bytes,64*1024*1024),null)
  assert.equal(await createImAudioProcessor({temporaryRoot:root}).toWav(bytes,signal()),null)
 }
 assert.equal(prepareSilk(valid,100),null);assert.deepEqual(await readdir(root),[])
}))

test('无FFmpeg或ffprobe也能将合成QQ语音转成16 kHz WAV',async()=>fixture(async root=>{
 // 合成的 440 Hz 正弦波，腾讯 SILK 封装，40 ms。
 const bytes=Buffer.from('AiMhU0lMS19WMzIAv8LGfYTJHW0sgtFJ2nAJpeJXJ6AupeNSDSli6w6M8cbeUwxTJDiHlPYa6J/qEeqhev9BALxEGAEIoO5yKnJTYGZb0hOtO0WZWILqwI/wrvVT51UeBduNit7NEpApxUSRvB42GDhQ8MrfPUzq+cCqp/qFZL8f','base64')
 const absent=join(root,'absent-tool')
 const audio=createImAudioProcessor({temporaryRoot:root,ffmpegPath:absent,ffprobePath:absent})
 assert.equal(await audio.probeAudioDuration(bytes,'silk',signal()),.04)
 const wav=await audio.toWav(bytes,signal())
 assert.ok(wav)
 assert.equal(Buffer.from(wav).readUInt32LE(24),16000)
 assert.equal(Buffer.from(wav).readUInt16LE(22),1)
 assert.equal(Buffer.from(wav).readUInt32LE(40),1280)
 assert.ok(wav.subarray(44).some(byte=>byte!==0))
 assert.deepEqual(await readdir(root),[])
}))

test('合成 SILK 经受限 WASM 解码，标准头兼容且取消超时清理',async()=>fixture(async root=>{
 const sample=samples['24000-tone']!
 const bytes=Buffer.from(sample.silk,'base64')
 const normalized=prepareSilk(bytes,64*1024*1024)
 assert.ok(normalized)
 const absent=join(root,'absent-tool')
 const audio=createImAudioProcessor({temporaryRoot:root,ffmpegPath:absent,ffprobePath:absent})
 const duration=1
 assert.equal(await audio.probeAudioDuration(bytes,'silk',signal()),duration)
 const actual=await audio.toWav(bytes,signal())
 assertSilkWav(actual,sample.pcm16kSha256)
 const standard=bytes[0]===2?bytes.subarray(1):bytes
 assert.deepEqual(await audio.toWav(standard,signal()),actual)
 await assert.rejects(run(process.execPath,[silkWorker],{timeout:5000,windowsHide:true}),
  error=>!!error&&typeof error==='object'&&'code'in error&&error.code===1)
 assert.equal(await createImAudioProcessor({temporaryRoot:root,transcodeTimeoutMs:1}).toWav(bytes,signal()),null)
 assert.equal(await createImAudioProcessor({temporaryRoot:root,probeTimeoutMs:1}).probeAudioDuration(bytes,'silk',signal()),null)
 const controller=new AbortController(),pending=audio.toWav(bytes,controller.signal)
 setTimeout(()=>controller.abort('synthetic-private-reason'),10)
 await assert.rejects(pending,{name:'AbortError',message:'IM 音频处理已取消'})
 assert.deepEqual(await readdir(root),[])
}))

test('四种采样率和音调、静音、扫频、噪声的标准与腾讯 SILK 均与参考 PCM 一致',{timeout:120_000},async()=>fixture(async root=>{
 const audio=createImAudioProcessor({temporaryRoot:root})
 for(const rate of [8000,12000,16000,24000]) for(const pattern of ['tone','silence','chirp','noise']){
  const sample=samples[String(rate)+'-'+pattern]!
  const input=Buffer.from(sample.silk,'base64')
  for(const bytes of [input,input.subarray(1)]){
   assertSilkWav(await audio.toWav(bytes,signal()),sample.pcm16kSha256)
  }
 }
}))
