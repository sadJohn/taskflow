import { create } from 'zustand'

interface SseState {
  connected: boolean
  arrivalVersion: number
  setConnected: (connected: boolean) => void
  bumpArrival: () => void
}

export const useSseStore = create<SseState>()((set) => ({
  connected: false,
  arrivalVersion: 0,
  setConnected: (connected) =>
    set((state) => (state.connected === connected ? state : { connected })),
  bumpArrival: () => set((state) => ({ arrivalVersion: state.arrivalVersion + 1 })),
}))

export function useSseConnected(): boolean {
  return useSseStore((state) => state.connected)
}

export function useNotificationArrivalVersion(): number {
  return useSseStore((state) => state.arrivalVersion)
}

/** 仅在通知到达序号变化时通知订阅者，避免连接状态变化误触发。 */
export function subscribeNotificationArrival(listener: () => void): () => void {
  return useSseStore.subscribe((state, prevState) => {
    if (state.arrivalVersion !== prevState.arrivalVersion) listener()
  })
}
