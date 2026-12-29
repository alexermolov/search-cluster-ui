import path from 'node:path'
import { app, BrowserWindow, Menu, shell } from 'electron'
import { registerIpcHandlers } from './ipc'
import { titleBarOverlay } from './windowChrome'
import { BookmarkStore } from './store/bookmarks'
import { ConnectionStore } from './store/connections'
import { KafkaConnectionStore } from './store/kafka-connections'
import { KafkaProduceHistoryStore } from './store/kafka-produce-history'
import { RedisConnectionStore } from './store/redis-connections'
import { PostmanCollectionStore } from './store/postman'
import { disconnectRedisClients } from './redis'

// Set by scripts/dev.mjs when running against the Vite dev server.
const DEV_RENDERER_URL = process.env.ELECTRON_RENDERER_URL

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1320,
    height: 880,
    minWidth: 960,
    minHeight: 620,
    backgroundColor: '#14161a',
    // Custom compact header: the native title bar is replaced by the
    // ProductNav row, while the window controls stay native via the overlay.
    titleBarStyle: 'hidden',
    titleBarOverlay: titleBarOverlay(),
    autoHideMenuBar: true,
    // dist/renderer/icon.png — also covers the unpackaged dev / package:win run,
    // where the exe itself does not carry the icon resource yet.
    icon: path.join(__dirname, '..', 'renderer', 'icon.png'),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  win.once('ready-to-show', () => win.show())

  // External links are opened in the system browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http:') || url.startsWith('https:')) {
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  if (DEV_RENDERER_URL) {
    void win.loadURL(DEV_RENDERER_URL)
  } else {
    void win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'))
  }

  return win
}

app.whenReady().then(() => {
  // No application menu bar: the compact header is the top of the window.
  Menu.setApplicationMenu(null)

  const { kafkaCache, mockServer } = registerIpcHandlers(
    new ConnectionStore(),
    new KafkaConnectionStore(),
    new RedisConnectionStore(),
    new PostmanCollectionStore(),
    new KafkaProduceHistoryStore(),
    new BookmarkStore(),
  )

  createMainWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
  })

  app.on('before-quit', async () => {
    await mockServer.stop()
    await kafkaCache.disconnectAll()
    disconnectRedisClients()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
