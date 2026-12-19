import { useRouter } from '@tanstack/react-router'
import { getSafeRedirect } from '@/lib/utils'

/** 安全跳转：校验目标地址为站内路径后再执行跳转，防止开放重定向。 */
export function useSafeRedirect() {
  const router = useRouter()
  return (redirectTo: string | undefined) => {
    router.history.push(getSafeRedirect(redirectTo))
  }
}
