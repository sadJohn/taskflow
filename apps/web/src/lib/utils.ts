import { type ClassValue, clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'
import { translateKey } from '@/i18n'
import { ApiError } from './api-error'

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message
  if (error instanceof Error && error.message) return error.message
  return translateKey('common.internal_error')
}
