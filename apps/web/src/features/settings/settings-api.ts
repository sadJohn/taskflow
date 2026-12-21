import type {
  AvatarUploadRequest,
  AvatarUploadUrlDto,
  ConfirmAvatarUploadInput,
  DeleteAccountInput,
  UpdateProfileInput,
  UserProfileDto,
} from '@repo/shared'
import { translateKey } from '@/i18n'
import { request } from '@/lib/api-client'
import { ApiError } from '@/lib/api-error'

export function updateProfile(input: UpdateProfileInput): Promise<UserProfileDto> {
  return request<UserProfileDto>('me', { method: 'PATCH', json: input })
}

export function createAvatarUploadUrl(input: AvatarUploadRequest): Promise<AvatarUploadUrlDto> {
  return request<AvatarUploadUrlDto>('me/avatar/upload-url', { method: 'POST', json: input })
}

export async function uploadAvatarObject(uploadUrl: string, blob: Blob): Promise<void> {
  const response = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': blob.type },
    body: blob,
  })
  if (!response.ok) {
    throw new ApiError({
      code: 'AVATAR_UPLOAD_FAILED',
      messageKey: 'settings.avatar.uploadFailed',
      message: translateKey('settings.avatar.uploadFailed'),
      status: response.status,
    })
  }
}

export function confirmAvatar(input: ConfirmAvatarUploadInput): Promise<UserProfileDto> {
  return request<UserProfileDto>('me/avatar', { method: 'PUT', json: input })
}

export function deleteAccount(input: DeleteAccountInput): Promise<null> {
  return request<null>('me', { method: 'DELETE', json: input })
}
