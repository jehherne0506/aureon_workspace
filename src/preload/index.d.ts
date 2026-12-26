import type { AureonApi } from '@shared/ipc-contract'

declare global {
  interface Window {
    aureon: AureonApi
  }
}

export {}
