import type {
  ConfirmedTaskImageDto,
  ConfirmTaskImageUploadInput,
  TaskImageContentType,
  TaskImageUploadRequest,
  TaskImageUploadUrlDto,
} from '@repo/shared'
import { translateKey } from '@/i18n'
import { request } from '@/lib/api-client'
import { ApiError } from '@/lib/api-error'

export function createTaskImageUploadUrl(
  input: TaskImageUploadRequest,
): Promise<TaskImageUploadUrlDto> {
  return request<TaskImageUploadUrlDto>('tasks/images/upload-url', { method: 'POST', json: input })
}

export async function uploadTaskImageObject(uploadUrl: string, file: Blob): Promise<void> {
  const response = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': file.type },
    body: file,
  })
  if (!response.ok) {
    throw new ApiError({
      code: 'TASK_IMAGE_UPLOAD_FAILED',
      messageKey: 'tasks.image.uploadFailed',
      message: translateKey('tasks.image.uploadFailed'),
      status: response.status,
    })
  }
}

export function confirmTaskImageUpload(
  input: ConfirmTaskImageUploadInput,
): Promise<ConfirmedTaskImageDto> {
  return request<ConfirmedTaskImageDto>('tasks/images/confirm', { method: 'POST', json: input })
}

export async function uploadTaskImage(file: File): Promise<string> {
  const { uploadUrl, objectKey } = await createTaskImageUploadUrl({
    contentType: file.type as TaskImageContentType,
  })
  await uploadTaskImageObject(uploadUrl, file)
  const { url } = await confirmTaskImageUpload({ objectKey })
  return url
}
