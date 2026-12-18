interface ImportMetaEnv {
  /** 后端服务地址（协议 + 域名 + 端口，不含 /api 前缀），默认 http://localhost:3000 */
  readonly VITE_API_BASE_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
