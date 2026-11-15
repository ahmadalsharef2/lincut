// ffmpeg encoder fed raw frames on stdin with flush-aware writes (SPEC §9.4 steps 3.5, 4, 5).
import { killProc, spawnTracked, type Tracked } from './procs'

/** The encoder process died or refused input; `framesWritten` decides whether the runner falls back. */
export class EncoderFailure extends Error {
  framesWritten: number
  log: string
  constructor(message: string, framesWritten: number, log: string) {
    super(message)
    this.framesWritten = framesWritten
    this.log = log
  }
}

export class Encoder {
  framesWritten = 0
  private t: Tracked
  private exitCode: number | null | undefined = undefined
  private failWaiters = new Set<(e: Error) => void>()

  constructor(ffmpeg: string, args: string[]) {
    this.t = spawnTracked(ffmpeg, args)
    this.t.proc.stdout.resume() // nothing useful on stdout; never let it fill up
    void this.t.exited.then((code) => {
      this.exitCode = code
      const err = this.failure(`encoder exited with code ${code}`)
      for (const f of [...this.failWaiters]) f(err)
      this.failWaiters.clear()
    })
  }

  private failure(message: string): EncoderFailure {
    const spawnErr = this.t.spawnError
    const msg = spawnErr ? `cannot start ffmpeg: ${spawnErr.message}` : message
    return new EncoderFailure(msg, this.framesWritten, this.t.stderr())
  }

  log(): string {
    return this.t.stderr()
  }

  /** Resolves once the frame has been handed to the pipe, so the caller may reuse `buf` afterwards. */
  write(buf: Uint8Array): Promise<void> {
    if (this.exitCode !== undefined) return Promise.reject(this.failure(`encoder exited with code ${this.exitCode}`))
    return new Promise<void>((resolve, reject) => {
      const fail = (e: Error) => {
        this.failWaiters.delete(fail)
        reject(e)
      }
      this.failWaiters.add(fail)
      this.t.proc.stdin.write(buf, (err) => {
        if (!this.failWaiters.has(fail)) return
        this.failWaiters.delete(fail)
        if (err) reject(this.failure(`write to encoder failed: ${err.message}`))
        else {
          this.framesWritten++
          resolve()
        }
      })
    })
  }

  /** Closes stdin and waits for a clean exit. */
  async finish(): Promise<void> {
    if (this.exitCode === undefined) this.t.proc.stdin.end()
    const code = await this.t.exited
    if (code !== 0) throw this.failure(`encoder exited with code ${code}`)
  }

  kill(): void {
    killProc(this.t.proc)
  }
}
