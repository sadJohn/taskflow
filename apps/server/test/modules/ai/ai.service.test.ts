import { AI_CONVERSATION_ID_HEADER, ErrorCode, MessageKey } from '@repo/shared'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BusinessException } from '../../../src/common/exceptions/business.exception.js'
import type { AiRepository } from '../../../src/modules/ai/ai.repository.js'
import { AiService } from '../../../src/modules/ai/ai.service.js'
import type { AiModelService } from '../../../src/modules/ai/ai-model.service.js'
import type { KnowledgeService } from '../../../src/modules/ai/knowledge/knowledge.service.js'
import type { ProjectService } from '../../../src/modules/projects/project.service.js'
import type { TaskService } from '../../../src/modules/tasks/task.service.js'

const {
  streamTextMock,
  stepCountIsMock,
  toolMock,
  toUIMessageStreamMock,
  createUIMessageStreamResponseMock,
} = vi.hoisted(() => ({
  streamTextMock: vi.fn(),
  stepCountIsMock: vi.fn((n: number) => `steps:${n}`),
  toolMock: vi.fn((config: unknown) => config),
  toUIMessageStreamMock: vi.fn(({ stream }: { stream: unknown }) => stream),
  createUIMessageStreamResponseMock: vi.fn(
    ({ headers }: { headers?: Record<string, string> }) =>
      new Response('data: done\n\n', { headers }),
  ),
}))
vi.mock('ai', () => ({
  streamText: streamTextMock,
  stepCountIs: stepCountIsMock,
  tool: toolMock,
  toUIMessageStream: toUIMessageStreamMock,
  createUIMessageStreamResponse: createUIMessageStreamResponseMock,
}))

const chatModel = { modelId: 'gemini-3.6-flash' }

const repositoryMock = {
  listConversations: vi.fn(),
  findConversationById: vi.fn(),
  listMessages: vi.fn(),
  deleteConversation: vi.fn(),
  createConversation: vi.fn(),
  createMessage: vi.fn(),
  listRecentMessages: vi.fn(),
  touchConversation: vi.fn(),
}
const modelMock = {
  requireChatModel: vi.fn(() => chatModel),
}
const knowledgeMock = {
  retrieveContext: vi.fn(),
}
function createService(): AiService {
  return new AiService(
    repositoryMock as unknown as AiRepository,
    modelMock as unknown as AiModelService,
    {} as unknown as ProjectService,
    {} as unknown as TaskService,
    knowledgeMock as unknown as KnowledgeService,
  )
}

function mockStream(onFinishText = '助手回答') {
  streamTextMock.mockImplementation(
    (options: {
      onFinish?: (event: { text: string; usage: unknown }) => Promise<void> | void
    }) => ({
      stream: {
        triggerFinish: () => options.onFinish?.({ text: onFinishText, usage: { totalTokens: 10 } }),
      },
    }),
  )
  toUIMessageStreamMock.mockImplementation(({ stream }: { stream: unknown }) => {
    void (stream as { triggerFinish?: () => unknown }).triggerFinish?.()
    return stream
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  streamTextMock.mockReset()
  toUIMessageStreamMock.mockReset()
  toUIMessageStreamMock.mockImplementation(({ stream }: { stream: unknown }) => stream)
  createUIMessageStreamResponseMock.mockImplementation(
    ({ headers }: { headers?: Record<string, string> }) =>
      new Response('data: done\n\n', { headers }),
  )
  modelMock.requireChatModel.mockImplementation(() => chatModel)
  knowledgeMock.retrieveContext.mockResolvedValue({ chunks: [], hasKnowledgeBase: true })
})

describe('AiService 会话 CRUD', () => {
  it('listConversations 映射分页 DTO', async () => {
    repositoryMock.listConversations.mockResolvedValue({
      items: [
        {
          id: 'c1',
          userId: 'u1',
          title: '标题',
          createdAt: new Date('2026-12-28T00:00:00.000Z'),
          updatedAt: new Date('2026-12-28T01:00:00.000Z'),
        },
      ],
      total: 1,
    })
    const result = await createService().listConversations('u1', { page: 1, pageSize: 20 })
    expect(repositoryMock.listConversations).toHaveBeenCalledWith('u1', { page: 1, pageSize: 20 })
    expect(result).toEqual({
      items: [
        {
          id: 'c1',
          title: '标题',
          createdAt: '2026-12-28T00:00:00.000Z',
          updatedAt: '2026-12-28T01:00:00.000Z',
        },
      ],
      total: 1,
      page: 1,
      pageSize: 20,
    })
  })

  it('listMessages 校验归属并返回升序消息，非本人/不存在抛 404', async () => {
    repositoryMock.findConversationById.mockResolvedValue(null)
    await expect(createService().listMessages('u2', 'c1')).rejects.toMatchObject({
      code: 'NOT_FOUND',
      messageKey: 'ai.error.conversation_not_found',
    })
    repositoryMock.findConversationById.mockResolvedValue({ id: 'c1', userId: 'u1' })
    repositoryMock.listMessages.mockResolvedValue([
      {
        id: 'm1',
        conversationId: 'c1',
        role: 'user',
        content: 'hi',
        createdAt: new Date('2026-12-28T00:00:00.000Z'),
      },
    ])
    await expect(createService().listMessages('u1', 'c1')).resolves.toEqual({
      items: [
        {
          id: 'm1',
          conversationId: 'c1',
          role: 'user',
          content: 'hi',
          createdAt: '2026-12-28T00:00:00.000Z',
        },
      ],
    })
  })

  it('deleteConversation 删除失败时抛 404', async () => {
    repositoryMock.deleteConversation.mockResolvedValue(false)
    await expect(createService().deleteConversation('u2', 'c1')).rejects.toMatchObject({
      code: 'NOT_FOUND',
      messageKey: 'ai.error.conversation_not_found',
    })
    repositoryMock.deleteConversation.mockResolvedValue(true)
    await expect(createService().deleteConversation('u1', 'c1')).resolves.toBeNull()
    expect(repositoryMock.deleteConversation).toHaveBeenCalledWith('c1', 'u1')
  })
})

describe('AiService 流式对话', () => {
  it('startChat 新建会话、保存用户消息并调用 streamText 带只读工具', async () => {
    repositoryMock.createConversation.mockResolvedValue({
      id: 'c1',
      userId: 'u1',
      title: '本周到期任务',
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    repositoryMock.createMessage.mockResolvedValue({ id: 'm1' })
    repositoryMock.listRecentMessages.mockResolvedValue([])
    mockStream()
    const service = createService()
    const result = await service.startChat('u1', {
      message: '本周到期任务',
      timezone: 'Asia/Shanghai',
    })
    expect(repositoryMock.createConversation).toHaveBeenCalledWith({
      userId: 'u1',
      title: '本周到期任务',
    })
    expect(repositoryMock.createMessage).toHaveBeenCalledWith({
      conversationId: 'c1',
      role: 'user',
      content: '本周到期任务',
    })
    const options = streamTextMock.mock.calls[0]?.[0]
    expect(Object.keys(options.tools).sort()).toEqual([
      'get_project',
      'get_task',
      'list_projects',
      'list_tasks',
    ])
    expect(options.stopWhen).toBe('steps:5')
    expect(options.system).toContain('Asia/Shanghai')
    expect(options.messages).toEqual([])
    expect(result.response.headers.get(AI_CONVERSATION_ID_HEADER)).toBe('c1')
    await vi.waitFor(() =>
      expect(repositoryMock.createMessage).toHaveBeenCalledWith({
        conversationId: 'c1',
        role: 'assistant',
        content: '助手回答',
      }),
    )
    expect(repositoryMock.touchConversation).toHaveBeenCalledWith('c1')
  })

  it('startChat 注入知识库检索上下文且改写入参历史不含当前消息', async () => {
    repositoryMock.findConversationById.mockResolvedValue({
      id: 'c1',
      userId: 'u1',
      title: '旧会话',
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    repositoryMock.createMessage.mockResolvedValue({ id: 'm3' })
    repositoryMock.listRecentMessages.mockResolvedValue([
      {
        id: 'm1',
        conversationId: 'c1',
        role: 'user',
        content: '怎么创建项目？',
        createdAt: new Date(),
      },
      {
        id: 'm2',
        conversationId: 'c1',
        role: 'assistant',
        content: '在项目页点击新建。',
        createdAt: new Date(),
      },
      {
        id: 'm3',
        conversationId: 'c1',
        role: 'user',
        content: '那怎么给它加成员？',
        createdAt: new Date(),
      },
    ])
    knowledgeMock.retrieveContext.mockResolvedValue({
      chunks: [{ title: '成员管理指南', content: '在项目设置中添加成员', score: 0.9 }],
      hasKnowledgeBase: true,
    })
    mockStream()

    await createService().startChat('u1', { message: '那怎么给它加成员？', conversationId: 'c1' })

    expect(knowledgeMock.retrieveContext).toHaveBeenCalledWith({
      message: '那怎么给它加成员？',
      history: [
        { role: 'user', content: '怎么创建项目？' },
        { role: 'assistant', content: '在项目页点击新建。' },
      ],
    })
    const options = streamTextMock.mock.calls[0]?.[0]
    expect(options.system).toContain('成员管理指南')
    expect(options.system).toContain('在项目设置中添加成员')
  })

  it('AI 未配置时抛 503 且不创建会话或保存消息', async () => {
    modelMock.requireChatModel.mockImplementationOnce(() => {
      throw new BusinessException(ErrorCode.AiUnavailable, MessageKey.AiUnavailable)
    })
    const service = createService()
    await expect(service.startChat('u1', { message: '你好' })).rejects.toMatchObject({
      code: 'AI_UNAVAILABLE',
      messageKey: 'ai.error.unavailable',
    })
    expect(repositoryMock.createConversation).not.toHaveBeenCalled()
    expect(repositoryMock.createMessage).not.toHaveBeenCalled()
    expect(streamTextMock).not.toHaveBeenCalled()
  })

  it('会话不存在或非本人时抛 404 且不保存消息', async () => {
    repositoryMock.findConversationById.mockResolvedValue(null)
    const service = createService()
    await expect(
      service.startChat('u2', { message: '你好', conversationId: 'c1' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', messageKey: 'ai.error.conversation_not_found' })
    expect(repositoryMock.createMessage).not.toHaveBeenCalled()
  })

  it('客户端中止时以累计文本落库一次，之后 onFinish 不重复写入', async () => {
    repositoryMock.createConversation.mockResolvedValue({
      id: 'c1',
      userId: 'u1',
      title: '你好',
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    repositoryMock.createMessage.mockResolvedValue({ id: 'm1' })
    repositoryMock.listRecentMessages.mockResolvedValue([])
    let capturedOptions: {
      onChunk?: (event: { chunk: { type: string; text?: string } }) => void
      onAbort?: (event: unknown) => Promise<void> | void
      onFinish?: (event: { text: string; usage: unknown }) => Promise<void> | void
    } = {}
    streamTextMock.mockImplementation((options: typeof capturedOptions) => {
      capturedOptions = options
      return { stream: {} }
    })
    const service = createService()
    await service.startChat('u1', { message: '你好' })

    capturedOptions.onChunk?.({ chunk: { type: 'text-delta', text: '部分' } })
    capturedOptions.onChunk?.({ chunk: { type: 'text-delta', text: '回答' } })
    capturedOptions.onChunk?.({ chunk: { type: 'text-start' } })
    await capturedOptions.onAbort?.({ callId: 'call-1', steps: [] })

    expect(repositoryMock.createMessage).toHaveBeenCalledTimes(2)
    expect(repositoryMock.createMessage).toHaveBeenLastCalledWith({
      conversationId: 'c1',
      role: 'assistant',
      content: '部分回答',
    })

    await capturedOptions.onFinish?.({ text: '部分回答', usage: { totalTokens: 10 } })
    expect(repositoryMock.createMessage).toHaveBeenCalledTimes(2)
  })
})
