import {
  type QueryKey,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { clearQueryCaches } from '@/lib/query-client'
import {
  fetchSession,
  type SignInInput,
  type SignUpInput,
  signIn,
  signOut,
  signUp,
} from './auth-api'

export const sessionQueryKey = ['session'] as const

// 用户私有缓存 Key，退出登录时统一清理；新增用户私有数据查询时需在此登记
export const PRIVATE_QUERY_KEYS: readonly QueryKey[] = [
  ['dashboard'],
  ['tasks'],
  ['notifications'],
  ['projects'],
  ['organizations'],
  ['ai'],
]

export const sessionQueryOptions = queryOptions({
  queryKey: sessionQueryKey,
  queryFn: fetchSession,
  // 短时间内复用登录态，过期后在路由守卫/窗口聚焦时重新向服务端确认
  staleTime: 30_000,
  refetchOnWindowFocus: true,
})

export function useSession() {
  return useQuery(sessionQueryOptions)
}

export function useSignIn() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: SignInInput) => signIn(input),
    // 主动拉取新会话写入缓存，避免仅失效活跃查询时路由守卫读到旧的 null
    onSuccess: () => queryClient.query({ ...sessionQueryOptions, staleTime: 0 }),
  })
}

export function useSignUp() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: SignUpInput) => signUp(input),
    onSuccess: () => queryClient.query({ ...sessionQueryOptions, staleTime: 0 }),
  })
}

export function useSignOut() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: signOut,
    onSuccess: async () => {
      queryClient.setQueryData(sessionQueryKey, null)
      await clearQueryCaches(queryClient, PRIVATE_QUERY_KEYS)
    },
  })
}
