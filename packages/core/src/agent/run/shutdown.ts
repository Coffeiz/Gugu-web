/** 给在途运行留出提交终态的时间，再取消仍在执行的运行并等待释放资源。 */
export async function drainAgentRuns(tasks: readonly Promise<unknown>[], cancelRemaining: () => Promise<unknown>): Promise<void> {
  if (!tasks.length) return
  const drained = Promise.allSettled(tasks)
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<false>(resolve => {
    timer = setTimeout(() => resolve(false), 1_000)
    if (typeof timer === 'object' && 'unref' in timer) timer.unref()
  })
  try {
    const finished = await Promise.race([
      drained.then(() => true),
      timeout,
    ])
    if (!finished) {
      try { await cancelRemaining() }
      finally { await drained }
    }
  } finally { clearTimeout(timer) }
}
