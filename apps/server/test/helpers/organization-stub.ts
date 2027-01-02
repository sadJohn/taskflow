import type { OrganizationService } from '../../src/modules/organizations/organization.service.js'

/**
 * 集成测试中只需要组织成员校验的 OrganizationService 替身：
 * 默认当前用户是任意组织成员，可按用例覆写 assertMember / isMember。
 */
export function createOrganizationServiceStub(
  overrides: Partial<Pick<OrganizationService, 'assertMember' | 'isMember'>> = {},
): OrganizationService {
  return {
    assertMember: async () => 'member' as const,
    isMember: async () => true,
    ...overrides,
  } as unknown as OrganizationService
}
