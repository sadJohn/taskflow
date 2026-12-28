export const KNOWLEDGE_ENQUEUER = Symbol('KNOWLEDGE_ENQUEUER')

export interface KnowledgeEnqueuer {
  enqueueIndex(documentId: string): Promise<boolean>
}

/** 未配置 REDIS_URL 时的空操作实现，调用方无需感知作业队列是否启用。 */
export const disabledKnowledgeEnqueuer: KnowledgeEnqueuer = {
  enqueueIndex: async () => false,
}
