import type { Activity } from '@gugu/sandbox/activity'

export const quietSeconds = 600
export const sampleInterval = 30_000

export class ShellWatchdog {
  private baseline: Activity | null = null
  private idle = 0
  private next: number
  private generation = 0
  limited = false
  constructor(
    private start: number,
    readonly seconds: number,
  ) {
    this.next = start + quietSeconds * 1000
  }
  delay(now: number) {
    return Math.max(1, this.next - now)
  }
  output(now: number) {
    this.generation++
    this.next = now + quietSeconds * 1000
    this.idle = 0
    this.baseline = null
    this.limited = false
  }
  async check(now: number, read: () => Promise<Activity | null>) {
    if (now - this.start >= this.seconds * 1000) return 'timed_out'
    if (now < this.next) return
    this.next = now + sampleInterval
    const generation = this.generation
    const current = await read()
    if (generation !== this.generation) return
    const previous = this.baseline
    this.limited = !current?.size
    this.baseline = this.limited ? null : current
    if (!current?.size || !previous || previous.size !== current.size) {
      this.idle = 0
      return
    }
    for (const [id, values] of current) {
      const old = previous.get(id)
      if (!old || old.length !== values.length || values.some((v, i) => v !== old[i])) {
        this.idle = 0
        if (old && values.some((v, i) => v < old[i]!)) {
          this.baseline = null
          this.limited = true
        }
        return
      }
    }
    if (++this.idle >= 3) return 'stalled'
  }
}
