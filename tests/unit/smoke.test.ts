import { describe, expect, it } from 'vitest'
import {
  APP_ID,
  APP_NAME,
  DATA_FOLDER_NAME,
  DB_FILE_NAME,
  DEFAULT_HOTKEY,
  MAIN_WINDOW
} from '@shared/constants'

describe('shared constants', () => {
  it('names the app Aureon and keeps the agreed defaults', () => {
    expect(APP_NAME).toBe('Aureon')
    expect(APP_ID).toBe('com.aureon.app')
    expect(DEFAULT_HOTKEY).toBe('Control+Alt+K')
    expect(DATA_FOLDER_NAME).toBe('Aureon')
    expect(DB_FILE_NAME).toBe('context.db')
    expect(MAIN_WINDOW).toEqual({ width: 1200, height: 800, minWidth: 960, minHeight: 640 })
  })
})
