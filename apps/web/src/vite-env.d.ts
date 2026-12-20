interface ImportMetaEnv {
  /** 后端服务地址（协议 + 域名 + 端口，不含 /api 前缀），默认 http://localhost:3000 */
  readonly VITE_API_BASE_URL?: string
  /** 是否展示 GitHub 登录入口，仅 "true" 时启用 */
  readonly VITE_GITHUB_AUTH_ENABLED?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
