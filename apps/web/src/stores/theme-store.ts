import { create } from 'zustand'
import {
  readStoredThemePreference,
  type ThemePreference,
  writeStoredThemePreference,
} from '@/lib/theme'

interface ThemeStore {
  preference: ThemePreference
  setPreference: (preference: ThemePreference) => void
}

export const useThemeStore = create<ThemeStore>()((set) => ({
  preference: readStoredThemePreference(),
  setPreference: (preference) => {
    writeStoredThemePreference(preference)
    set({ preference })
  },
}))
