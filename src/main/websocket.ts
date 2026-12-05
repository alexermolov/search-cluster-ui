import WebSocket from 'ws'
import type { WebSocketConnectInput, WebSocketEvent } from '../shared/ipc'

type Notify = (event: WebSocketEvent) => void

/** Live sockets keyed by the caller-generated connection id. */
const connections = new Map<string, WebSocket>()

function headerRecord(headers: WebSocketConnectInput['headers']): Record<string, string> {
  const record: Record<string, string> = {}
  for (const header of headers) {
    const key = header.key.trim()
    if (!header.enabled || key === '') continue
    record[key] = header.value
  }
  return record
}

/** Tear a socket down without emitting a close event (used on reconnect/close). */
function dispose(id: string): void {
  const socket = connections.get(id)
  if (!socket) return
  connections.delete(id)
  try {
    socket.removeAllListeners()
    socket.terminate()
  } catch {
    // Already closed; nothing to clean up.
  }
}

/**
 * Open a WebSocket and stream its lifecycle back through `notify`. Resolves once
 * the socket is open and rejects if the handshake fails.
 */
export function connectWebSocket(
  input: WebSocketConnectInput,
  notify: Notify,
): Promise<void> {
  dispose(input.id)

  let socket: WebSocket
  try {
    socket = new WebSocket(input.url, {
      headers: headerRecord(input.headers),
      ...(input.verifyTls ? {} : { rejectUnauthorized: false }),
    })
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : String(error))
  }

  connections.set(input.id, socket)
  let opened = false

  socket.on('message', (data, isBinary) => {
    const buffer = Array.isArray(data)
      ? Buffer.concat(data)
      : Buffer.isBuffer(data)
        ? data
        : Buffer.from(data as ArrayBuffer)
    notify({
      id: input.id,
      type: 'message',
      data: isBinary ? buffer.toString('base64') : buffer.toString('utf8'),
      binary: isBinary,
    })
  })
  socket.on('close', (code, reason) => {
    connections.delete(input.id)
    notify({ id: input.id, type: 'close', code, reason: reason.toString() })
  })
  socket.on('error', (error) => {
    notify({ id: input.id, type: 'error', message: error.message })
  })

  return new Promise<void>((resolve, reject) => {
    socket.once('open', () => {
      opened = true
      notify({ id: input.id, type: 'open' })
      resolve()
    })
    socket.once('error', (error) => {
      if (!opened) {
        connections.delete(input.id)
        reject(new Error(error.message))
      }
    })
  })
}

/** Send a text frame on an open socket. */
export function sendWebSocket(id: string, data: string): void {
  const socket = connections.get(id)
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    throw new Error('WebSocket is not connected')
  }
  socket.send(data)
}

/** Close a socket if one exists for `id`. */
export function closeWebSocket(id: string): void {
  dispose(id)
}
