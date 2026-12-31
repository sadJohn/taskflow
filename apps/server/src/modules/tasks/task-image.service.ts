import { Injectable } from '@nestjs/common'
import type {
  ConfirmedTaskImageDto,
  ConfirmTaskImageUploadInput,
  TaskImageUploadRequest,
  TaskImageUploadUrlDto,
} from '@repo/shared'
import { StorageService } from '../storage/storage.service.js'

@Injectable()
export class TaskImageService {
  constructor(private readonly storage: StorageService) {}

  createUploadUrl(userId: string, input: TaskImageUploadRequest): Promise<TaskImageUploadUrlDto> {
    return this.storage.createTaskImageUploadUrl(userId, input.contentType)
  }

  confirmUpload(
    userId: string,
    input: ConfirmTaskImageUploadInput,
  ): Promise<ConfirmedTaskImageDto> {
    return this.storage.confirmTaskImageUpload(userId, input.objectKey)
  }
}
