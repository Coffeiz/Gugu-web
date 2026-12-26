import { describe, expect, it } from 'vitest'
import { stageDesktopToolAudio, transcribeDesktopToolAudio } from '../src/main/modules/agent/media-transcription.js'

describe('桌面媒体工具语音转写', () => {
  it('通过临时文件交接大于 RPC 帧的音频，调用结束后删除文件', async () => {
    const bytes = Buffer.alloc(300 * 1024, 7)
    const signal = new AbortController().signal
    let request: Record<string, unknown> = {}
    const transcript = await stageDesktopToolAudio({ bytes, mime: 'audio/wav', ext: 'wav' }, async params => {
      request = params
      expect(JSON.stringify(params).length).toBeLessThan(256)
      return transcribeDesktopToolAudio(params, signal, async (audio, requestSignal) => {
        expect(audio.bytes).toEqual(bytes)
        expect(requestSignal).toBe(signal)
        return '转写结果'
      })
    })
    expect(transcript).toBe('转写结果')
    await expect(transcribeDesktopToolAudio(request, signal, async () => '不可达')).rejects.toThrow('音频转写参数无效')
  })
})
