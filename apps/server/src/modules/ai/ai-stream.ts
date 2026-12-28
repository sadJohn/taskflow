import type { NodeResponse } from '@nestjs/platform-node'
import { AI_CONVERSATION_ID_HEADER } from '@repo/shared'

/**
 * 客户端断开（如停止生成）时 NodeResponse 会触发 close 且未正常 end，
 * 此时中止模型调用，避免继续消耗 token。
 */
export function createRequestAbortController(response: NodeResponse): AbortController {
  const controller = new AbortController()
  response.on('close', () => {
    if (!response.writableEnded) {
      controller.abort()
    }
  })
  return controller
}

function isAbortError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'AbortError' || (error as { code?: string }).code === 'ABORT_ERR')
  )
}

/**
 * 将 AI SDK 的 UI Message Stream 透传为 SSE 响应。
 * Content-Type 固定覆盖为 text/event-stream，会话 ID 通过响应头回传给前端。
 */
export async function pipeUiMessageStream(
  response: Response,
  nodeResponse: NodeResponse,
): Promise<void> {
  nodeResponse.statusCode = response.status
  nodeResponse.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
  nodeResponse.setHeader('Cache-Control', 'no-store, no-transform')
  nodeResponse.setHeader('X-Accel-Buffering', 'no')
  const conversationId = response.headers.get(AI_CONVERSATION_ID_HEADER)
  if (conversationId !== null) {
    nodeResponse.setHeader(AI_CONVERSATION_ID_HEADER, conversationId)
  }
  nodeResponse.flushHeaders()

  if (!response.body) {
    nodeResponse.end()
    return
  }

  const reader = response.body.getReader()
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (value) nodeResponse.write(value)
    }
    nodeResponse.end()
  } catch (error) {
    nodeResponse.end()
    if (isAbortError(error)) {
      // 客户端已断开，静默返回
      return
    }
    throw error
  }
}
