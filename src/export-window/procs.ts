// Child-process bookkeeping and exact-size stream reads for the export window.
import { childProcess, type ChildProcessByStdio } from './node'

const live = new Set<ChildProcessByStdio>()

export class ExportError extends Error {
  code: string
  log: string
  constructor(code: string, message: string, log = '') {
    super(message)
    this.code = code
    this.log = log
  }
}

export interface Tracked {
  proc: ChildProcessByStdio
  /** Resolves with the exit code (null when killed by a signal). Never rejects. */
  exited: Promise<number | null>
  stderr(): string
  readonly spawnError: Error | null
}

/** Spawns ffmpeg-like tools with piped stdio, keeps the last 32 KB of stderr, and registers them for killAll(). */
export function spawnTracked(cmd: string, args: string[]): Tracked {
  const proc = childProcess.spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'] }) as ChildProcessByStdio
  live.add(proc)
  let err = ''
  let spawnError: Error | null = null
  proc.stderr.setEncoding('utf8')
  proc.stderr.on('data', (d: string) => {
    err += d
    if (err.length > 65536) err = err.slice(-32768)
  })
  proc.stdin.on('error', () => { /* EPIPE surfaces through write()/exit */ })
  const exited = new Promise<number | null>((resolve) => {
    proc.once('error', (e) => {
      spawnError = e
      live.delete(proc)
      resolve(-1)
    })
    proc.once('close', (code) => {
      live.delete(proc)
      resolve(code)
    })
  })
  return { proc, exited, stderr: () => err, get spawnError() { return spawnError } }
}

export function killProc(proc: ChildProcessByStdio): void {
  if (proc.exitCode !== null || proc.signalCode !== null) return
  try { proc.stdin.destroy() } catch { /* ignore */ }
  try { proc.stdout.destroy() } catch { /* ignore */ }
  proc.kill('SIGTERM')
  setTimeout(() => {
    if (proc.exitCode === null && proc.signalCode === null) proc.kill('SIGKILL')
  }, 2000)
}

export function killAll(): void {
  for (const p of [...live]) killProc(p)
}

export function liveCount(): number {
  return live.size
}

/**
 * Reads exactly `n` bytes at a time from a child's stdout, with backpressure (pauses the stream when more
 * than `maxBuffered` bytes are waiting). `read()` resolves with the filled byte count (< n only at EOF).
 */
export class ExactReader {
  private chunks: Uint8Array[] = []
  private buffered = 0
  private ended = false
  private waiter: (() => void) | null = null
  private stream: NodeJS.ReadableStream
  private maxBuffered: number

  constructor(stream: NodeJS.ReadableStream, maxBuffered: number) {
    this.stream = stream
    this.maxBuffered = maxBuffered
    stream.on('data', (c: Uint8Array) => {
      this.chunks.push(c)
      this.buffered += c.length
      if (this.buffered > this.maxBuffered) stream.pause()
      this.wake()
    })
    const end = () => {
      this.ended = true
      this.wake()
    }
    stream.on('end', end)
    stream.on('close', end)
    stream.on('error', end)
  }

  get eof(): boolean {
    return this.ended && this.buffered === 0
  }

  private wake(): void {
    const w = this.waiter
    this.waiter = null
    w?.()
  }

  /** Fills `dst` (or skips `dst.length` bytes when `discard`) and returns the number of bytes delivered. */
  async read(dst: Uint8Array, discard = false): Promise<number> {
    const n = dst.length
    let got = 0
    while (got < n) {
      if (this.buffered === 0) {
        if (this.ended) break
        this.stream.resume()
        await new Promise<void>((r) => { this.waiter = r })
        continue
      }
      const c = this.chunks[0]
      const take = Math.min(c.length, n - got)
      if (!discard) dst.set(take === c.length ? c : c.subarray(0, take), got)
      got += take
      this.buffered -= take
      if (take === c.length) this.chunks.shift()
      else this.chunks[0] = c.subarray(take)
    }
    if (this.buffered <= this.maxBuffered) this.stream.resume()
    return got
  }
}
