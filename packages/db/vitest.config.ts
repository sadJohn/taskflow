import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      '@repo/shared': fileURLToPath(new URL('../shared/src/index.ts', import.meta.url)),
    },
  },
  test: {
    include: ['test/**/*.test.ts'],
    globalSetup: ['./test/global-setup.ts'],
    // 多个测试文件共用同一个测试库且会 TRUNCATE 数据，必须串行执行避免相互清表
    fileParallelism: false,
    testTimeout: 15_000,
    hookTimeout: 30_000,
  },
})
