import type { NotificationDto, NotificationJobPayload } from '@repo/shared'
import type { Job } from 'bullmq'
import { UnrecoverableError } from 'bullmq'
import type { PinoLogger } from 'nestjs-pino'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getRequestId } from '../../../src/common/logging/request-context.js'
import type { NotificationService } from '../../../src/modules/notifications/notification.service.js'
import type { NotificationJobRepository } from '../../../src/modules/notifications/notification-job.repository.js'
import { isNotificationRelevant } from '../../../src/modules/notifications/notification-relevance.js'
import { NotificationProcessor } from '../../../src/modules/notifications/queue/notification.processor.js'
import type { NotificationRealtimeService } from '../../../src/modules/realtime/notification-realtime.service.js'

const { createMock, findTaskStateMock, publishMock } = vi.hoisted(() => ({
  createMock: vi.fn(),
  findTaskStateMock: vi.fn(),
  publishMock: vi.fn(),
}))

const service = { create: createMock } as unknown as NotificationService
const repository = { findTaskState: findTaskStateMock } as unknown as NotificationJobRepository
const realtime = { publishNotification: publishMock } as unknown as NotificationRealtimeService
const pinoLoggerStub = {
  runInContext: (fn: () => unknown) => fn(),
} as unknown as PinoLogger
const processor = new NotificationProcessor(service, repository, realtime, pinoLoggerStub)
const jobOf = (name: string, data: unknown): Job =>
  ({ id: 'j1', name, data, opts: { attempts: 3 } }) as unknown as Job

const assignedPayload: NotificationJobPayload = {
  recipientId: 'u2',
  type: 'task_assigned',
  taskId: 't1',
  dedupeKey: 'task_assigned:t1:2026-12-19T10:00:00.000Z',
  data: { taskId: 't1', title: '任务', actorId: 'u1' },
}

const createdDto: NotificationDto = {
  id: 'n1',
  type: 'task_assigned',
  taskId: 't1',
  data: assignedPayload.data,
  readAt: null,
  createdAt: '2026-12-20T10:00:00.000Z',
}

beforeEach(() => {
  createMock.mockReset()
  findTaskStateMock.mockReset()
  publishMock.mockReset()
})

describe('isNotificationRelevant', () => {
  const task = {
    id: 't1',
    userId: 'u1',
    assigneeId: 'u2',
    status: 'todo' as const,
    dueAt: new Date('2026-12-19T12:00:00.000Z'),
  }

  it('分配 / 评论 / 到期提醒的当前有效性判定', () => {
    expect(isNotificationRelevant(assignedPayload, task)).toBe(true)
    expect(isNotificationRelevant(assignedPayload, { ...task, assigneeId: 'u3' })).toBe(false)
    expect(isNotificationRelevant(assignedPayload, null)).toBe(false)
    expect(
      isNotificationRelevant(
        {
          ...assignedPayload,
          type: 'task_commented',
          data: { taskId: 't1', title: '任务', commentId: 'c1', actorId: 'u1' },
        },
        task,
      ),
    ).toBe(true)
    expect(
      isNotificationRelevant(
        {
          ...assignedPayload,
          type: 'task_commented',
          data: { taskId: 't1', title: '任务', commentId: 'c1', actorId: 'u2' },
        },
        task,
      ),
    ).toBe(false)
    const duePayload: NotificationJobPayload = {
      ...assignedPayload,
      type: 'task_due_soon',
      data: { taskId: 't1', title: '任务', dueAt: '2026-12-19T12:00:00.000Z' },
    }
    expect(isNotificationRelevant(duePayload, task)).toBe(true)
    expect(isNotificationRelevant(duePayload, { ...task, status: 'completed' })).toBe(false)
    expect(
      isNotificationRelevant(duePayload, {
        ...task,
        dueAt: new Date('2026-12-19T13:00:00.000Z'),
      }),
    ).toBe(false)
    expect(
      isNotificationRelevant(
        { ...assignedPayload, type: 'daily_summary', taskId: null, data: { date: '2026-12-19' } },
        null,
      ),
    ).toBe(true)
  })
})

describe('NotificationProcessor.process', () => {
  it('未知任务类型 / 非法负载 / 任务失效均抛 UnrecoverableError 且不写库', async () => {
    await expect(processor.process(jobOf('unknown', {}))).rejects.toBeInstanceOf(UnrecoverableError)
    await expect(
      processor.process(jobOf('send-notification', { recipientId: '' })),
    ).rejects.toBeInstanceOf(UnrecoverableError)
    findTaskStateMock.mockResolvedValue(null)
    await expect(
      processor.process(jobOf('send-notification', assignedPayload)),
    ).rejects.toBeInstanceOf(UnrecoverableError)
    expect(createMock).not.toHaveBeenCalled()
  })

  it('有效且未重复的通知写入成功；重复通知跳过不报错', async () => {
    findTaskStateMock.mockResolvedValue({
      id: 't1',
      userId: 'u1',
      assigneeId: 'u2',
      status: 'todo',
      dueAt: null,
    })
    createMock.mockResolvedValueOnce(createdDto).mockResolvedValueOnce(null)

    await expect(
      processor.process(jobOf('send-notification', assignedPayload)),
    ).resolves.toBeUndefined()
    await expect(
      processor.process(jobOf('send-notification', assignedPayload)),
    ).resolves.toBeUndefined()
    expect(createMock).toHaveBeenCalledTimes(2)
    expect(publishMock).toHaveBeenCalledTimes(1)
    expect(publishMock).toHaveBeenCalledWith('u2', createdDto)
  })

  it('实时推送抛错不影响作业成功', async () => {
    findTaskStateMock.mockResolvedValue({
      id: 't1',
      userId: 'u1',
      assigneeId: 'u2',
      status: 'todo',
      dueAt: null,
    })
    createMock.mockResolvedValueOnce(createdDto)
    publishMock.mockImplementationOnce(() => {
      throw new Error('socket down')
    })

    await expect(
      processor.process(jobOf('send-notification', assignedPayload)),
    ).resolves.toBeUndefined()
    expect(createMock).toHaveBeenCalledTimes(1)
  })

  it('写入时瞬态异常原样抛出以便 BullMQ 重试', async () => {
    findTaskStateMock.mockResolvedValue({
      id: 't1',
      userId: 'u1',
      assigneeId: 'u2',
      status: 'todo',
      dueAt: null,
    })
    createMock.mockRejectedValue(new Error('db down'))
    await expect(processor.process(jobOf('send-notification', assignedPayload))).rejects.toThrow(
      'db down',
    )
  })

  it('在来源请求 requestId 的日志与业务上下文中处理作业', async () => {
    findTaskStateMock.mockResolvedValue({
      id: 't1',
      userId: 'u1',
      assigneeId: 'u2',
      status: 'todo',
      dueAt: null,
    })
    const observed: Array<string | undefined> = []
    createMock.mockImplementationOnce(async () => {
      observed.push(getRequestId())
      return createdDto
    })
    const runInContext = vi.fn((fn: () => unknown) => fn())
    const processorWithSpy = new NotificationProcessor(service, repository, realtime, {
      runInContext,
    } as unknown as PinoLogger)

    await processorWithSpy.process(
      jobOf('send-notification', { ...assignedPayload, requestId: 'req-abc' }),
    )

    expect(runInContext).toHaveBeenCalledWith(expect.any(Function), {
      bindings: { requestId: 'req-abc' },
    })
    expect(observed).toEqual(['req-abc'])
  })

  it('失败事件日志同样绑定作业 requestId', () => {
    const runInContext = vi.fn((fn: () => unknown) => fn())
    const processorWithSpy = new NotificationProcessor(service, repository, realtime, {
      runInContext,
    } as unknown as PinoLogger)

    processorWithSpy.onFailed(
      jobOf('send-notification', { ...assignedPayload, requestId: 'req-abc' }),
      new Error('boom'),
    )

    expect(runInContext).toHaveBeenCalledWith(expect.any(Function), {
      bindings: { requestId: 'req-abc' },
    })
  })
})
