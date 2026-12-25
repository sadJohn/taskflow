export interface AllowedCorsOriginOptions {
  corsOrigins: readonly string[]
  nodeEnv: 'development' | 'test' | 'production'
}

/** REST 与 SSE 共用同一套来源判定，避免两处规则漂移。 */
export function resolveAllowedCorsOrigin(options: AllowedCorsOriginOptions): string[] | boolean {
  return options.corsOrigins.length > 0
    ? [...options.corsOrigins]
    : options.nodeEnv !== 'production'
}
