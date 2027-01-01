import { GUARDS_METADATA } from '@nestjs/common/constants'
import { describe, expect, it, vi } from 'vitest'
import { AuthGuard } from '../../../src/common/guards/auth.guard.js'
import type { SessionUser } from '../../../src/modules/auth/auth.service.js'
import { PresenceController } from '../../../src/modules/sse/presence.controller.js'
import type { PresenceService } from '../../../src/modules/sse/presence.service.js'

const user: SessionUser = { id: 'u9', email: 'u9@example.com', isAdmin: false }

describe('PresenceController', () => {
  it('list 解析 userIds 并委托 presence.listOnline，返回 PresenceDto', async () => {
    const listOnline = vi.fn(async () => ['u2'])
    const controller = new PresenceController({
      listOnline,
    } as unknown as PresenceService)

    const result = await controller.list(user, { userIds: 'u1,u2,,u2,u3' })

    expect(listOnline).toHaveBeenCalledTimes(1)
    expect(listOnline).toHaveBeenCalledWith(['u1', 'u2', 'u3'])
    expect(result).toEqual({ onlineUserIds: ['u2'] })
  })

  it('list 方法声明 AuthGuard 鉴权', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, PresenceController.prototype.list)
    expect(guards).toContain(AuthGuard)
  })
})
