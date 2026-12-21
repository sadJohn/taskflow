import type { DeleteAccountInput, UpdateProfileInput, UserProfileDto } from '@repo/shared'
import { type QueryClient, useMutation, useQueryClient } from '@tanstack/react-query'
import { activityKeys } from '@/features/activities/activity-hooks'
import { changePassword } from '@/features/auth/auth-api'
import { PRIVATE_QUERY_KEYS, sessionQueryKey } from '@/features/auth/auth-hooks'
import { commentKeys } from '@/features/comments/comment-hooks'
import { projectKeys } from '@/features/projects/project-hooks'
import { clearQueryCaches } from '@/lib/query-client'
import { AVATAR_OUTPUT_TYPE } from './avatar-image'
import {
  confirmAvatar,
  createAvatarUploadUrl,
  deleteAccount,
  updateProfile,
  uploadAvatarObject,
} from './settings-api'

export async function invalidateUserDisplayQueries(queryClient: QueryClient): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: [...projectKeys.all, 'members'] }),
    queryClient.invalidateQueries({ queryKey: commentKeys.all }),
    queryClient.invalidateQueries({ queryKey: activityKeys.all }),
  ])
}

function applyUpdatedProfile(queryClient: QueryClient, updated: UserProfileDto): Promise<void> {
  queryClient.setQueryData(sessionQueryKey, updated)
  return invalidateUserDisplayQueries(queryClient)
}

export function useUpdateProfile() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: UpdateProfileInput) => updateProfile(input),
    onSuccess: (updated) => applyUpdatedProfile(queryClient, updated),
  })
}

export function useUploadAvatar() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (blob: Blob) => {
      const { uploadUrl, objectKey } = await createAvatarUploadUrl({
        contentType: AVATAR_OUTPUT_TYPE,
      })
      await uploadAvatarObject(uploadUrl, blob)
      return confirmAvatar({ objectKey })
    },
    onSuccess: (updated) => applyUpdatedProfile(queryClient, updated),
  })
}

export function useChangePassword() {
  return useMutation({
    mutationFn: (input: { currentPassword: string; newPassword: string }) => changePassword(input),
  })
}

export function useDeleteAccount() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: DeleteAccountInput) => deleteAccount(input),
    onSuccess: async () => {
      queryClient.setQueryData(sessionQueryKey, null)
      await clearQueryCaches(queryClient, PRIVATE_QUERY_KEYS)
    },
  })
}
