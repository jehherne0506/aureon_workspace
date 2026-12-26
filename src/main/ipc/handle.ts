/**
 * The one place that turns an IPC request into an envelope:
 * parse the input with zod, call the handler, catch everything, and return
 * `{ ok: true, data }` or `{ ok: false, error }`. Nothing throws across the
 * bridge.
 */

import type { ZodType } from 'zod'
import type { IpcEnvelope, IpcErrorPayload } from '@shared/ipc-contract'

/** A failure the handler chose on purpose (NOT_FOUND, NOT_IMPLEMENTED, ...). */
export class IpcFailure extends Error {
  readonly code: string
  readonly details?: unknown

  constructor(code: string, message: string, details?: unknown) {
    super(message)
    this.name = 'IpcFailure'
    this.code = code
    this.details = details
  }
}

/** Just the part of Electron's ipcMain that Aureon uses; tests pass a fake. */
export interface HandlerRegistrar {
  handle(channel: string, listener: (event: unknown, ...args: unknown[]) => unknown): void
}

/** The listener an invoke handler is turned into. */
export type IpcListener = (event: unknown, raw: unknown) => Promise<IpcEnvelope<unknown>>

export type InvokeHandler<I, O> = (input: I) => O | Promise<O>

/** Registers one channel: `(channel, schema, fn) => void`. */
export type Handle = <I, O>(channel: string, schema: ZodType<I>, fn: InvokeHandler<I, O>) => void

function toErrorPayload(error: unknown): IpcErrorPayload {
  if (error instanceof IpcFailure) {
    return error.details === undefined
      ? { code: error.code, message: error.message }
      : { code: error.code, message: error.message, details: error.details }
  }
  if (error instanceof Error) {
    return { code: 'INTERNAL_ERROR', message: error.message }
  }
  return { code: 'INTERNAL_ERROR', message: 'Unexpected error' }
}

/**
 * Builds the listener for one channel. Exported so tests can call it without
 * Electron, and used by `handle` below.
 */
export function createListener<I, O>(
  channel: string,
  schema: ZodType<I>,
  fn: InvokeHandler<I, O>
): IpcListener {
  return async (_event: unknown, raw: unknown): Promise<IpcEnvelope<unknown>> => {
    const parsed = schema.safeParse(raw)
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => ({
        path: issue.path.map(String).join('.'),
        message: issue.message
      }))
      return {
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: `Invalid input for ${channel}`, details }
      }
    }

    try {
      const data = await fn(parsed.data)
      return { ok: true, data }
    } catch (error) {
      return { ok: false, error: toErrorPayload(error) }
    }
  }
}

/** Turns a registrar (Electron's ipcMain, or a fake in tests) into `handle`. */
export function createHandle(registrar: HandlerRegistrar): Handle {
  return (channel, schema, fn) => {
    registrar.handle(channel, createListener(channel, schema, fn))
  }
}
