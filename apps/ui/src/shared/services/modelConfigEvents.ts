/** 每个窗口共用一个通道，仅广播失效信号。发送端不会收到自身消息。 */
const eventName = 'gugu-chat-models-changed'
const channelName = 'gugu-model-config'
let channel: BroadcastChannel | undefined
let subscribers = 0

function refreshWindow() {
  window.dispatchEvent(new Event(eventName))
}

export function notifyModelConfigChanged() {
  refreshWindow()
  if (typeof BroadcastChannel === 'undefined') return
  const sender = channel ?? new BroadcastChannel(channelName)
  sender.postMessage('changed')
  if (sender !== channel) sender.close()
}

export function subscribeModelConfigChanged(refresh: () => void) {
  window.addEventListener(eventName, refresh)
  subscribers++
  if (!channel && typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel(channelName)
    // 转发给本窗口的模型缓存和选择器，避免再次向其他窗口广播。
    channel.onmessage = event => { if (event.data === 'changed') refreshWindow() }
  }
  let active = true
  return () => {
    if (!active) return
    active = false
    window.removeEventListener(eventName, refresh)
    if (--subscribers === 0) {
      channel?.close()
      channel = undefined
    }
  }
}
