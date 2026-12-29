import { existsSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Resolves the bundled Aureon icon (resources/icon.png).
 * Returns undefined if missing so the app still starts in stripped environments.
 */
export function resolveAppIconPath(): string | undefined {
  const candidates = [
    join(process.resourcesPath, 'icon.png'),
    join(__dirname, '../../resources/icon.png')
  ]
  return candidates.find((candidate) => existsSync(candidate))
}
