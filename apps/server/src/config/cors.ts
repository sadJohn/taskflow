export interface AllowedCorsOriginOptions {
  corsOrigins: readonly string[]
  nodeEnv: 'development' | 'test' | 'production'
}

/** HTTP CORS 与 Socket.IO 握手共用同一套来源判定，避免两处规则漂移。 */
export function resolveAllowedCorsOrigin(options: AllowedCorsOriginOptions): string[] | boolean {
  return options.corsOrigins.length > 0
    ? [...options.corsOrigins]
    : options.nodeEnv !== 'production'
}
