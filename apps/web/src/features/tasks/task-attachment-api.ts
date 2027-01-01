import {
  type ConfirmTaskAttachmentUploadInput,
  resolveTaskAttachmentContentType,
  type TaskAttachmentContentType,
  type TaskAttachmentDownloadUrlDto,
  type TaskAttachmentDto,
  type TaskAttachmentUploadRequest,
  type TaskAttachmentUploadUrlDto,
} from '@repo/shared'
import { translateKey } from '@/i18n'
import { request } from '@/lib/api-client'
import { ApiError } from '@/lib/api-error'

function taskAttachmentsPath(taskId: string): string {
  return `tasks/${encodeURIComponent(taskId)}/attachments`
}

export function createTaskAttachmentUploadUrl(
  taskId: string,
  input: TaskAttachmentUploadRequest,
): Promise<TaskAttachmentUploadUrlDto> {
  return request<TaskAttachmentUploadUrlDto>(`${taskAttachmentsPath(taskId)}/upload-url`, {
    method: 'POST',
    json: input,
  })
}

export async function uploadTaskAttachmentObject(
  uploadUrl: string,
  file: Blob,
  contentType: TaskAttachmentContentType,
): Promise<void> {
  // 预签名 PUT 绑定规范 Content-Type，必须与申请上传地址时提交的类型一致
  const response = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': contentType },
    body: file,
  })
  if (!response.ok) {
    throw new ApiError({
      code: 'TASK_ATTACHMENT_UPLOAD_FAILED',
      messageKey: 'tasks.attachments.uploadFailed',
      message: translateKey('tasks.attachments.uploadFailed'),
      status: response.status,
    })
  }
}

export function confirmTaskAttachment(
  taskId: string,
  input: ConfirmTaskAttachmentUploadInput,
): Promise<TaskAttachmentDto> {
  return request<TaskAttachmentDto>(taskAttachmentsPath(taskId), { method: 'POST', json: input })
}

export function listTaskAttachments(taskId: string): Promise<TaskAttachmentDto[]> {
  return request<TaskAttachmentDto[]>(taskAttachmentsPath(taskId))
}

export function getTaskAttachmentDownloadUrl(
  taskId: string,
  attachmentId: string,
): Promise<TaskAttachmentDownloadUrlDto> {
  return request<TaskAttachmentDownloadUrlDto>(
    `${taskAttachmentsPath(taskId)}/${encodeURIComponent(attachmentId)}/download-url`,
  )
}

export async function removeTaskAttachment(taskId: string, attachmentId: string): Promise<void> {
  await request<null>(`${taskAttachmentsPath(taskId)}/${encodeURIComponent(attachmentId)}`, {
    method: 'DELETE',
  })
}

export async function uploadTaskAttachment(taskId: string, file: File): Promise<TaskAttachmentDto> {
  const contentType = resolveTaskAttachmentContentType(file.name)
  if (!contentType) {
    throw new ApiError({
      code: 'INVALID_TASK_ATTACHMENT_TYPE',
      messageKey: 'tasks.attachments.invalidType',
      message: translateKey('tasks.attachments.invalidType'),
      status: 400,
    })
  }
  const { uploadUrl, objectKey } = await createTaskAttachmentUploadUrl(taskId, {
    contentType,
    sizeBytes: file.size,
  })
  await uploadTaskAttachmentObject(uploadUrl, file, contentType)
  return confirmTaskAttachment(taskId, { objectKey, originalName: file.name })
}
