import { GUARDS_METADATA } from '@nestjs/common/constants'
import { describe, expect, it, vi } from 'vitest'
import { RATE_LIMIT_METADATA_KEY } from '../../../src/common/decorators/rate-limit.decorator.js'
import { AuthGuard } from '../../../src/common/guards/auth.guard.js'
import { RateLimitGuard } from '../../../src/common/guards/rate-limit.guard.js'
import type { SessionUser } from '../../../src/modules/auth/auth.service.js'
import { ProjectController } from '../../../src/modules/projects/project.controller.js'
import type { ProjectService } from '../../../src/modules/projects/project.service.js'

const user: SessionUser = { id: 'u1', email: 'u1@example.com', isAdmin: false }

function setup() {
  const service = { create: vi.fn(), transferOwnership: vi.fn() }
  const controller = new ProjectController(service as unknown as ProjectService)
  return { controller, service }
}

describe('ProjectController.create', () => {
  it('把当前用户、Idempotency-Key 与请求体传给服务', async () => {
    const { controller, service } = setup()
    const body = { name: '项目', status: 'active' as const, orgId: null }
    const result = { id: 'p1' }
    service.create.mockResolvedValue(result)

    await expect(controller.create(user, 'key-1', body)).resolves.toBe(result)
    expect(service.create).toHaveBeenCalledWith('u1', body, 'key-1')
  })

  it('未提供 Idempotency-Key 时透传 undefined', async () => {
    const { controller, service } = setup()
    const body = { name: '项目', status: 'active' as const, orgId: null }
    service.create.mockResolvedValue({ id: 'p1' })

    await controller.create(user, undefined, body)
    expect(service.create).toHaveBeenCalledWith('u1', body, undefined)
  })
})

describe('ProjectController.addMember 限流元数据', () => {
  it('类级守卫为 AuthGuard，方法级守卫为 RateLimitGuard', () => {
    const classGuards = Reflect.getMetadata(GUARDS_METADATA, ProjectController)
    expect(classGuards).toContain(AuthGuard)

    const method = ProjectController.prototype.addMember
    const methodGuards = Reflect.getMetadata(GUARDS_METADATA, method)
    expect(methodGuards).toEqual([RateLimitGuard])
    expect(Reflect.getMetadata(RATE_LIMIT_METADATA_KEY, method)).toEqual({
      name: 'project-member-add',
      limit: 10,
      windowMs: 60_000,
    })
  })
})

describe('ProjectController.transferOwnership', () => {
  it('把当前用户、项目 id 与请求体传给服务', async () => {
    const { controller, service } = setup()
    const result = { id: 'p1' }
    service.transferOwnership.mockResolvedValue(result)

    await expect(controller.transferOwnership(user, 'p1', { userId: 'u2' })).resolves.toBe(result)
    expect(service.transferOwnership).toHaveBeenCalledWith('u1', 'p1', { userId: 'u2' })
  })
})
