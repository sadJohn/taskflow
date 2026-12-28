import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AiRepository } from '../../../src/modules/ai/ai.repository.js'
import { AiService } from '../../../src/modules/ai/ai.service.js'
import type { AiModelService } from '../../../src/modules/ai/ai-model.service.js'
import type { ProjectService } from '../../../src/modules/projects/project.service.js'
import type { TaskService } from '../../../src/modules/tasks/task.service.js'

const repositoryMock = {
  listConversations: vi.fn(),
  findConversationById: vi.fn(),
  listMessages: vi.fn(),
  deleteConversation: vi.fn(),
}
const modelMock = {
  requireChatModel: vi.fn(() => ({ modelId: 'gemini-3.6-flash' })),
}
function createService(): AiService {
  return new AiService(
    repositoryMock as unknown as AiRepository,
    modelMock as unknown as AiModelService,
    {} as unknown as ProjectService,
    {} as unknown as TaskService,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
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
