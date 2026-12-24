import { Worker } from 'node:worker_threads'

import type { OgRenderContext, OgRenderOutput, OgWorkerRenderer } from './types.js'
import type { WorkerRequest, WorkerResponse, WorkerRuntimeData } from './worker-protocol.js'

interface PendingJob {
  context: OgRenderContext
  data: unknown
  reject: (error: Error) => void
  resolve: (output: OgRenderOutput) => void
}

interface ActiveJob extends PendingJob {
  id: number
}

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error))

export class OgWorkerPool {
  readonly #active = new Map<Worker, ActiveJob>()
  readonly #idle: Worker[] = []
  readonly #queue: PendingJob[] = []
  /** Workers that have not exited or failed. */
  readonly #running = new Set<Worker>()
  readonly #workers: Worker[] = []
  #closing = false
  #nextId = 1
  /** Why new jobs are refused: the pool closed, or one of its workers failed. */
  #stopped: Error | undefined

  /** `runtime` is the worker entry point. Tests pass the TypeScript source, which Node runs directly. */
  constructor(renderer: OgWorkerRenderer, size: number, runtime = new URL('./worker-runtime.js', import.meta.url)) {
    const workerData: WorkerRuntimeData = {
      exportName: renderer.exportName,
      ...(renderer.factoryModule ? { factoryModule: renderer.factoryModule } : {}),
      module: renderer.module
    }

    for (let index = 0; index < size; index += 1) {
      const worker = new Worker(runtime, { workerData })

      worker.on('error', error => {
        this.#failWorker(worker, error instanceof Error ? error : new Error(String(error), { cause: error }))
      })

      // Workers only stop on close(). Any other exit, even with code 0, would strand the worker's job.
      worker.on('exit', code => {
        this.#failWorker(
          worker,
          new Error(
            `OG renderer worker exited unexpectedly with code ${code}. ` +
              'The renderer or a library it uses may have called process.exit().'
          )
        )
      })

      worker.on('message', (response: WorkerResponse) => {
        this.#finish(worker, response)
      })

      this.#workers.push(worker)

      this.#running.add(worker)

      this.#idle.push(worker)
    }
  }

  render(data: unknown, context: OgRenderContext): Promise<OgRenderOutput> {
    if (this.#stopped) return Promise.reject(this.#stopped)

    return new Promise((resolve, reject) => {
      this.#queue.push({ context, data, reject, resolve })

      this.#dispatch()
    })
  }

  async close(): Promise<void> {
    if (!this.#closing) {
      this.#closing = true

      this.#stopped = new Error('The OG renderer worker pool is closed.')

      const cancelled = new Error('The OG renderer worker pool closed before the card finished rendering.')
      const jobs = [...this.#active.values(), ...this.#queue.splice(0)]

      this.#active.clear()

      this.#idle.splice(0)

      for (const job of jobs) job.reject(cancelled)
    }

    await Promise.all(this.#workers.map(worker => worker.terminate()))
  }

  #dispatch(): void {
    while (this.#idle.length > 0 && this.#queue.length > 0) {
      const worker = this.#idle.shift()
      const job = this.#queue.shift()

      if (!worker || !job) return

      const active: ActiveJob = { ...job, id: this.#nextId }

      const request: WorkerRequest = {
        context: job.context,
        data: job.data,
        id: active.id
      }

      this.#nextId += 1

      try {
        worker.postMessage(request)

        this.#active.set(worker, active)
      } catch (error) {
        // Cloning failed before anything reached the worker, so it can take the next job.
        this.#idle.unshift(worker)

        job.reject(
          new Error(
            `Unable to send card data to the OG renderer worker: ${errorMessage(error)} ` +
              'Worker renderers receive a structured clone of card data, ' +
              'so use plain values instead of functions, URL objects or other values that cannot be cloned.',
            { cause: error }
          )
        )
      }
    }
  }

  #failWorker(worker: Worker, error: Error): void {
    // close() has already settled every job, and a worker that already failed must not fail twice.
    if (this.#closing || !this.#running.delete(worker)) return

    const active = this.#active.get(worker)

    this.#active.delete(worker)

    this.#removeIdle(worker)

    // A renderer that breaks one worker is likely to break the others, so stop instead of replacing it.
    this.#stopped ??= new Error(`OG renderer worker pool stopped after a worker failed: ${error.message}`, {
      cause: error
    })

    active?.reject(error)

    for (const job of this.#queue.splice(0)) job.reject(this.#stopped)
  }

  #finish(worker: Worker, response: WorkerResponse): void {
    const active = this.#active.get(worker)

    if (active?.id !== response.id) {
      this.#failWorker(worker, new Error('Received an unexpected OG renderer worker response.'))

      return
    }

    this.#active.delete(worker)

    this.#idle.push(worker)

    if (response.ok) {
      active.resolve(response.output)
    } else {
      const error = new Error(response.error.message)

      if (response.error.stack) error.stack = response.error.stack

      active.reject(error)
    }

    this.#dispatch()
  }

  #removeIdle(worker: Worker): void {
    const index = this.#idle.indexOf(worker)

    if (index >= 0) this.#idle.splice(index, 1)
  }
}
