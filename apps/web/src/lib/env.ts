import { z } from 'zod'

const apiBaseUrlSchema = z.url()

export function resolveApiBaseUrl(raw: string | undefined): string {
  return apiBaseUrlSchema.parse(raw ?? 'http://localhost:3000').replace(/\/+$/, '')
}

export function resolveGithubAuthEnabled(raw: unknown): boolean {
  return raw === 'true'
}

export const env = {
  apiBaseUrl: resolveApiBaseUrl(import.meta.env.VITE_API_BASE_URL),
  githubAuthEnabled: resolveGithubAuthEnabled(import.meta.env.VITE_GITHUB_AUTH_ENABLED),
}
