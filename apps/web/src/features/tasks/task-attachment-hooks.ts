import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  listTaskAttachments,
  removeTaskAttachment,
  uploadTaskAttachment,
} from './task-attachment-api'

export const taskAttachmentKeys = {
  all: ['tasks', 'attachments'] as const,
  list: (taskId: string) => [...taskAttachmentKeys.all, taskId] as const,
}

export function useTaskAttachments(taskId: string) {
  return useQuery({
    queryKey: taskAttachmentKeys.list(taskId),
    queryFn: () => listTaskAttachments(taskId),
  })
}

export function useUploadTaskAttachment(taskId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (file: File) => uploadTaskAttachment(taskId, file),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: taskAttachmentKeys.list(taskId) }),
  })
}

export function useDeleteTaskAttachment(taskId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (attachmentId: string) => removeTaskAttachment(taskId, attachmentId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: taskAttachmentKeys.list(taskId) }),
  })
}
