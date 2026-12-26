import type { AureonApi } from '@shared/types'

declare global {
  interface Window {
    aureon: AureonApi
  }
}

export {}
