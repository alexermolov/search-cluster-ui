import type { BrowserWindow } from 'electron'
import type { AppTheme } from '../shared/ipc'

/**
 * Height of the compact app header. Keep in sync with `--titlebar-height`
 * in src/renderer/src/app.css (the renderer also reads the WCO env variable
 * `titlebar-area-height` when available).
 */
export const TITLE_BAR_HEIGHT = 36

/** Native window-controls overlay colors matching --bg-panel / --text per theme. */
const TITLE_BAR_THEME: Record<AppTheme, { color: string; symbolColor: string }> = {
  dark: { color: '#1a1d23', symbolColor: '#e7eaf0' },
  light: { color: '#ffffff', symbolColor: '#1c2430' },
}

/** `BrowserWindow` options for the hidden title bar with an overlay. */
export function titleBarOverlay(): Electron.TitleBarOverlayOptions {
  return { ...TITLE_BAR_THEME.dark, height: TITLE_BAR_HEIGHT }
}

/** Repaint the overlay to follow the renderer theme (no-op on macOS). */
export function applyTitleBarTheme(win: BrowserWindow, theme: AppTheme): void {
  if (process.platform === 'darwin') return
  win.setTitleBarOverlay({ ...TITLE_BAR_THEME[theme], height: TITLE_BAR_HEIGHT })
}
