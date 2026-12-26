import { contextBridge } from 'electron'
import type { AureonApi } from '@shared/types'

// The bridge is empty until P2 adds the IPC channels. It exists now so the
// renderer, the sandbox flag and the CSP are all wired from the first commit.
const api: AureonApi = { ready: true }

contextBridge.exposeInMainWorld('aureon', api)
