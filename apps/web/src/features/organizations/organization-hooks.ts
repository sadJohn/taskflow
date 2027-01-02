import type {
  CreateOrganizationInput,
  TransferOwnershipInput,
  UpdateOrganizationInput,
} from '@repo/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { dashboardKeys } from '@/features/dashboard/dashboard-hooks'
import { projectKeys } from '@/features/projects/project-hooks'
import { taskKeys } from '@/features/tasks/task-hooks'
import {
  acceptOrganizationInvitation,
  createOrganization,
  createOrganizationInvitation,
  getOrganization,
  leaveOrganization,
  listOrganizationInvitations,
  listOrganizationMembers,
  listOrganizations,
  previewOrganizationInvitation,
  removeOrganization,
  removeOrganizationMember,
  revokeOrganizationInvitation,
  transferOrganizationOwnership,
  updateOrganization,
} from './organization-api'

export const organizationKeys = {
  all: ['organizations'] as const,
  lists: () => [...organizationKeys.all, 'list'] as const,
  detail: (id: string | null) => [...organizationKeys.all, 'detail', id] as const,
  members: (id: string | null) => [...organizationKeys.all, 'members', id] as const,
  invitations: (id: string | null) => [...organizationKeys.all, 'invitations', id] as const,
  preview: (token: string | null) => [...organizationKeys.all, 'preview', token] as const,
}

export function useOrganizations() {
  return useQuery({
    queryKey: organizationKeys.lists(),
    queryFn: listOrganizations,
  })
}

export function useOrganization(id: string | null) {
  return useQuery({
    queryKey: organizationKeys.detail(id),
    queryFn: () => getOrganization(id as string),
    enabled: id !== null,
  })
}

export function useOrganizationMembers(id: string | null) {
  return useQuery({
    queryKey: organizationKeys.members(id),
    queryFn: () => listOrganizationMembers(id as string),
    enabled: id !== null,
  })
}

/** 仅组织所有者可查询邀请列表，调用方可通过 enabled 控制是否发起请求 */
export function useOrganizationInvitations(id: string | null, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: organizationKeys.invitations(id),
    queryFn: () => listOrganizationInvitations(id as string),
    enabled: id !== null && (options.enabled ?? true),
  })
}

export function useOrganizationInvitationPreview(token: string | null) {
  return useQuery({
    queryKey: organizationKeys.preview(token),
    queryFn: () => previewOrganizationInvitation(token as string),
    enabled: token !== null,
  })
}

export function useCreateOrganization() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateOrganizationInput) => createOrganization(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: organizationKeys.lists() }),
  })
}

export function useUpdateOrganization() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateOrganizationInput }) =>
      updateOrganization(id, input),
    onSuccess: (updated, { id }) => {
      queryClient.setQueryData(organizationKeys.detail(id), updated)
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: organizationKeys.lists() }),
        queryClient.invalidateQueries({ queryKey: organizationKeys.detail(id) }),
      ])
    },
  })
}

export function useDeleteOrganization() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => removeOrganization(id),
    onSuccess: (_data, id) => {
      queryClient.removeQueries({ queryKey: organizationKeys.detail(id) })
      return queryClient.invalidateQueries({ queryKey: organizationKeys.lists() })
    },
  })
}

/** 成员关系变化（移除/退出）会影响组织项目与任务的可见范围 */
function invalidateMembershipScopes(queryClient: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: projectKeys.lists() }),
    queryClient.invalidateQueries({ queryKey: taskKeys.lists() }),
    queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
  ])
}

export function useRemoveOrganizationMember(orgId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (userId: string) => removeOrganizationMember(orgId, userId),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: organizationKeys.lists() }),
        queryClient.invalidateQueries({ queryKey: organizationKeys.detail(orgId) }),
        queryClient.invalidateQueries({ queryKey: organizationKeys.members(orgId) }),
        invalidateMembershipScopes(queryClient),
      ]),
  })
}

export function useLeaveOrganization(orgId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => leaveOrganization(orgId),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: organizationKeys.lists() }),
        queryClient.invalidateQueries({ queryKey: organizationKeys.detail(orgId) }),
        queryClient.invalidateQueries({ queryKey: organizationKeys.members(orgId) }),
        invalidateMembershipScopes(queryClient),
      ]),
  })
}

export function useTransferOrganizationOwnership(orgId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: TransferOwnershipInput) => transferOrganizationOwnership(orgId, input),
    onSuccess: (updated) => {
      queryClient.setQueryData(organizationKeys.detail(orgId), updated)
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: organizationKeys.lists() }),
        queryClient.invalidateQueries({ queryKey: organizationKeys.detail(orgId) }),
        queryClient.invalidateQueries({ queryKey: organizationKeys.members(orgId) }),
      ])
    },
  })
}

export function useCreateOrganizationInvitation(orgId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => createOrganizationInvitation(orgId),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: organizationKeys.invitations(orgId) }),
  })
}

export function useRevokeOrganizationInvitation(orgId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (invitationId: string) => revokeOrganizationInvitation(invitationId),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: organizationKeys.invitations(orgId) }),
  })
}

export function useAcceptOrganizationInvitation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (token: string) => acceptOrganizationInvitation(token),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: organizationKeys.lists() }),
        // 加入组织后可见的项目/任务/仪表盘范围随之变化
        invalidateMembershipScopes(queryClient),
      ]),
  })
}
