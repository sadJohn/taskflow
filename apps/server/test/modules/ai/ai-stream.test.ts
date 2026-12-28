import type { NodeResponse } from '@nestjs/platform-node'
import { AI_CONVERSATION_ID_HEADER } from '@repo/shared'
import { describe, expect, it, vi } from 'vitest'
import {
  createRequestAbortController,
  pipeUiMessageStream,
} from '../../../src/modules/ai/ai-stream.js'

describe('AI 流式响应工具', () => {
  it('客户端在响应未结束时断开则中止信号', () => {
    const listeners = new Map<string, () => void>()
    const response = {
      writableEnded: false,
      on: (event: string, listener: () => void) => listeners.set(event, listener),
    } as unknown as NodeResponse
    const controller = createRequestAbortController(response)
    listeners.get('close')?.()
    expect(controller.signal.aborted).toBe(true)
  })

  it('响应已结束后的 close 不中止信号', () => {
    const listeners = new Map<string, () => void>()
    const response = {
      writableEnded: true,
      on: (event: string, listener: () => void) => listeners.set(event, listener),
    } as unknown as NodeResponse
    const controller = createRequestAbortController(response)
    listeners.get('close')?.()
    expect(controller.signal.aborted).toBe(false)
  })

  it('设置 SSE 响应头并透传 Web Stream 内容', async () => {
    const headers = new Headers({
      'content-type': 'text/event-stream; charset=utf-8',
      [AI_CONVERSATION_ID_HEADER]: 'c1',
    })
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: hi\n\n'))
        controller.close()
      },
    })
    const webResponse = new Response(body, { status: 200, headers })
    const chunks: string[] = []
    const responseHeaders: Record<string, string> = {}
    const nodeResponse = {
      statusCode: 0,
      writableEnded: false,
      headers: responseHeaders,
      setHeader: vi.fn(function (
        this: { headers: Record<string, string> },
        key: string,
        value: string,
      ) {
        this.headers[key.toLowerCase()] = value
      }),
      flushHeaders: vi.fn(),
      write: vi.fn((chunk: Uint8Array) => {
        chunks.push(new TextDecoder().decode(chunk))
        return true
      }),
      end: vi.fn(),
      once: vi.fn(),
      on: vi.fn(),
      emit: vi.fn(),
      removeListener: vi.fn(),
      off: vi.fn(),
      writable: true,
    } as unknown as NodeResponse

    await pipeUiMessageStream(webResponse, nodeResponse)
    expect(nodeResponse.statusCode).toBe(200)
    expect(responseHeaders['content-type']).toContain('text/event-stream')
    expect(responseHeaders['cache-control']).toBe('no-store, no-transform')
    expect(responseHeaders['x-accel-buffering']).toBe('no')
    expect(responseHeaders['x-conversation-id']).toBe('c1')
    expect(chunks.join('')).toContain('data: hi')
  })
})
