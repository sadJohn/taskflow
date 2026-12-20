import { GUARDS_METADATA } from '@nestjs/common/constants'
import { describe, expect, it, vi } from 'vitest'
import { AuthGuard } from '../../../src/common/guards/auth.guard.js'
import { MeController } from '../../../src/modules/me/me.controller.js'
import type { MeService } from '../../../src/modules/me/me.service.js'

const user = { id: 'u1', email: 'u1@example.com' }

describe('MeController', () => {
  it('getProfile 将当前用户 id 传给服务', async () => {
    const service = { getProfile: vi.fn().mockResolvedValue({ id: 'u1' }) }
    const controller = new MeController(service as unknown as MeService)
    await expect(controller.getProfile(user)).resolves.toEqual({ id: 'u1' })
    expect(service.getProfile).toHaveBeenCalledWith('u1')
  })

  it('updateProfile 将当前用户 id 与请求体传给服务', async () => {
    const service = { updateProfile: vi.fn().mockResolvedValue({ id: 'u1', name: 'Bob' }) }
    const controller = new MeController(service as unknown as MeService)
    const body = { name: 'Bob' }
    await expect(controller.updateProfile(user, body)).resolves.toMatchObject({ name: 'Bob' })
    expect(service.updateProfile).toHaveBeenCalledWith('u1', body)
  })

  it('类级守卫为 AuthGuard', () => {
    const classGuards = Reflect.getMetadata(GUARDS_METADATA, MeController)
    expect(classGuards).toContain(AuthGuard)
  })
})
