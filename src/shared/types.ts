/**
 * Types shared by the main process, the preload bridge and the renderer.
 * The IPC contract is filled in during P2; for now it only declares the
 * shape of the bridge the renderer sees.
 */

/** The API the preload script exposes to the renderer as `window.aureon`. */
export interface AureonApi {
  readonly ready: true
}
