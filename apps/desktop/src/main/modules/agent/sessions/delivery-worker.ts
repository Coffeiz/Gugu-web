/** 合并一次执行期间到达的唤醒。关闭时不再排定下一轮，并等待已开始的投递。 */
export function createDeliveryWorker(signal: AbortSignal, drain: (signal: AbortSignal) => Promise<boolean>) {
  let deliveryTimer: ReturnType<typeof setTimeout> | undefined
  let drainingDelivery: Promise<void> | undefined
  let deliveryRequested = false
  function wakeSessionDelivery() {
    if (signal.aborted) return
    deliveryRequested = true
    if (drainingDelivery) return
    clearTimeout(deliveryTimer)
    deliveryRequested = false
    let retry = true
    drainingDelivery = drain(signal).then(pending => { retry = pending })
      .catch(() => { /* 数据已持久化，下次继续尝试。 */ })
      .finally(() => {
        drainingDelivery = undefined
        if (!signal.aborted) {
          if (deliveryRequested) wakeSessionDelivery()
          else if (retry) deliveryTimer = setTimeout(wakeSessionDelivery, 1_000)
        }
      })
  }
  return {
    wakeSessionDelivery,
    async close() {
      clearTimeout(deliveryTimer)
      await drainingDelivery
    },
  }
}
