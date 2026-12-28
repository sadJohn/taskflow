import { Global, Module } from '@nestjs/common'
import { AiModelService } from './ai-model.service.js'

/** 全局 AI 模型模块：供 AiModule 与后续 KnowledgeModule 共享注入，避免模块循环依赖。 */
@Global()
@Module({
  providers: [AiModelService],
  exports: [AiModelService],
})
export class AiModelModule {}
