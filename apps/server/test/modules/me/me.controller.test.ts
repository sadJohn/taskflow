import { GUARDS_METADATA } from '@nestjs/common/constants'
import type { NodeResponse } from '@nestjs/platform-node'
import { describe, expect, it, vi } from 'vitest'
import { RATE_LIMIT_METADATA_KEY } from '../../../src/common/decorators/rate-limit.decorator.js'
import { AuthGuard } from '../../../src/common/guards/auth.guard.js'
import { RateLimitGuard } from '../../../src/common/guards/rate-limit.guard.js'
import type { ConfigService } from '../../../src/config/config.service.js'
import { buildExpiredSessionCookie } from '../../../src/modules/auth/auth-config.js'
import { MeController } from '../../../src/modules/me/me.controller.js'
import type { MeService } from '../../../src/modules/me/me.service.js'

const user = { id: 'u1', email: 'u1@example.com', isAdmin: false }
const config = { get: () => 'http://localhost:3000' } as unknown as ConfigService

function createController(service: Record<string, unknown>): MeController {
  return new MeController(service as unknown as MeService, config)
}

describe('MeController', () => {
  it('getProfile 将当前用户 id 传给服务', async () => {
    const service = { getProfile: vi.fn().mockResolvedValue({ id: 'u1' }) }
    const controller = createController(service)
    await expect(controller.getProfile(user)).resolves.toEqual({ id: 'u1' })
    expect(service.getProfile).toHaveBeenCalledWith('u1')
  })

  it('updateProfile 将当前用户 id 与请求体传给服务', async () => {
    const service = { updateProfile: vi.fn().mockResolvedValue({ id: 'u1', name: 'Bob' }) }
    const controller = createController(service)
    const body = { name: 'Bob' }
    await expect(controller.updateProfile(user, body)).resolves.toMatchObject({ name: 'Bob' })
    expect(service.updateProfile).toHaveBeenCalledWith('u1', body)
  })

  it('createAvatarUploadUrl 将当前用户 id 与请求体传给服务', async () => {
    const service = {
      createAvatarUploadUrl: vi.fn().mockResolvedValue({ objectKey: 'avatars/u1/a.webp' }),
    }
    const controller = createController(service)
    const body = { contentType: 'image/webp' as const }
    await expect(controller.createAvatarUploadUrl(user, body)).resolves.toMatchObject({
      objectKey: 'avatars/u1/a.webp',
    })
    expect(service.createAvatarUploadUrl).toHaveBeenCalledWith('u1', body)
  })

  it('updateAvatar 将当前用户 id 与请求体传给服务', async () => {
    const service = { updateAvatar: vi.fn().mockResolvedValue({ id: 'u1' }) }
    const controller = createController(service)
    const body = { objectKey: 'avatars/u1/a.webp' }
    await expect(controller.updateAvatar(user, body)).resolves.toMatchObject({ id: 'u1' })
    expect(service.updateAvatar).toHaveBeenCalledWith('u1', body)
  })

  it('deleteAccount 注销后清理会话 Cookie 并返回 null', async () => {
    const service = { deleteAccount: vi.fn().mockResolvedValue(null) }
    const controller = createController(service)
    const response = { setHeader: vi.fn() }
    const body = { confirmEmail: 'a@b.com' }
    await expect(
      controller.deleteAccount(user, body, response as unknown as NodeResponse),
    ).resolves.toBeNull()
    expect(service.deleteAccount).toHaveBeenCalledWith('u1', body)
    expect(response.setHeader).toHaveBeenCalledWith(
      'Set-Cookie',
      buildExpiredSessionCookie('http://localhost:3000'),
    )
  })

  it('类级守卫为 AuthGuard', () => {
    const classGuards = Reflect.getMetadata(GUARDS_METADATA, MeController)
    expect(classGuards).toContain(AuthGuard)
  })
})

describe('MeController 头像接口限流元数据', () => {
  it('createAvatarUploadUrl 限制 30 次/分钟', () => {
    const method = MeController.prototype.createAvatarUploadUrl
    expect(Reflect.getMetadata(GUARDS_METADATA, method)).toEqual([RateLimitGuard])
    expect(Reflect.getMetadata(RATE_LIMIT_METADATA_KEY, method)).toEqual({
      name: 'me-avatar-upload-url',
      limit: 30,
      windowMs: 60_000,
    })
  })

  it('updateAvatar 限制 20 次/分钟', () => {
    const method = MeController.prototype.updateAvatar
    expect(Reflect.getMetadata(GUARDS_METADATA, method)).toEqual([RateLimitGuard])
    expect(Reflect.getMetadata(RATE_LIMIT_METADATA_KEY, method)).toEqual({
      name: 'me-avatar-update',
      limit: 20,
      windowMs: 60_000,
    })
  })
})

describe('MeController 注销接口限流元数据', () => {
  it('deleteAccount 限制 3 次/分钟', () => {
    const method = MeController.prototype.deleteAccount
    expect(Reflect.getMetadata(GUARDS_METADATA, method)).toEqual([RateLimitGuard])
    expect(Reflect.getMetadata(RATE_LIMIT_METADATA_KEY, method)).toEqual({
      name: 'me-delete',
      limit: 3,
      windowMs: 60_000,
    })
  })
})
