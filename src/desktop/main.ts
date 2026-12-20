import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  safeStorage,
  session,
  shell,
  screen,
  type IpcMainInvokeEvent,
} from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  active,
  initService,
  shutdown,
  closeDatabase,
  getStore,
  snapshot,
  dispatch,
  widgetClosed,
} from './service'
let main: BrowserWindow | undefined, widget: BrowserWindow | undefined
let small = false,
  scale = 1,
  quitting = false
const page = join(__dirname, 'index.html')
function notify() {
  for (const w of [main, widget])
    if (w && !w.isDestroyed() && !w.webContents.isDestroyed()) w.webContents.send('change')
}
function showMain() {
  if (!main) return
  main.show()
  if (main.isMinimized()) main.restore()
  main.focus()
}
function windowFor(panel = false) {
  const win = new BrowserWindow({
    title: panel ? 'OmniTeam · 团队监视器' : 'OmniTeam',
    show: false,
    backgroundColor: panel ? '#00000000' : '#fbfcfe',
    width: panel ? 368 : 1320,
    height: panel ? 498 : 850,
    minWidth: panel ? 200 : 960,
    minHeight: panel ? 50 : 630,
    icon: join(__dirname, 'icon.png'),
    frame: !panel,
    transparent: panel,
    alwaysOnTop: panel,
    skipTaskbar: panel,
    resizable: !panel,
    ...(panel
      ? { hasShadow: false }
      : {
          titleBarStyle: 'hidden',
          titleBarOverlay: { color: '#ffffff', symbolColor: '#263451', height: 48 },
        }),
    webPreferences: {
      partition: panel ? 'omni-monitor' : undefined,
      preload: join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      webviewTag: false,
      spellcheck: false,
    },
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.webContents.on('will-attach-webview', (e) => e.preventDefault())
  win.once('ready-to-show', () => {
    if (!panel) win.show()
    else {
      sizeWidget()
      win.showInactive()
    }
  })
  void win.loadFile(page, { hash: panel ? 'monitor' : 'workspace' })
  return win
}
function sizeWidget(first = false) {
  if (!widget) return
  const rect = widget.getBounds(),
    area = (first ? screen.getPrimaryDisplay() : screen.getDisplayMatching(rect)).workArea
  const w = small ? 328 : 370,
    h = small ? 72 : 512
  const fit = Math.min(scale, area.width / w, area.height / h)
  const width = Math.round(w * fit),
    height = Math.round(h * fit)
  const maxX = area.x + area.width - width,
    maxY = area.y + area.height - height
  const pos = getStore().get<{ x: number; y: number }>('widget-location', {
    x: maxX - 22,
    y: area.y + 54,
  })
  const x = Math.max(area.x, Math.min(maxX, first ? pos.x : rect.x + rect.width - width))
  const y = Math.max(area.y, Math.min(maxY, first ? pos.y : rect.y))
  widget.webContents.setZoomFactor(fit)
  widget.setBounds({ x, y, width, height })
}
function toggleWidget() {
  if (widget) {
    widget.close()
    return
  }
  widget = windowFor(true)
  sizeWidget(true)
  widget.on('moved', () => {
    if (widget && !quitting) getStore().put('widget-location', widget.getBounds())
  })
  widget.once('closed', () => {
    widget = undefined
    if (!quitting && main && !main.isVisible()) showMain()
    widgetClosed()
  })
  notify()
}
function trusted(e: IpcMainInvokeEvent) {
  if (e.sender !== main?.webContents && e.sender !== widget?.webContents) throw Error('未知来源')
  if (
    e.senderFrame !== e.sender.mainFrame ||
    e.senderFrame?.url.split('#')[0] !== pathToFileURL(page).href
  )
    throw Error('不允许的页面')
}

async function init() {
  Menu.setApplicationMenu(null)
  let proxy: string | undefined
  // Only propagate a standard local HTTP proxy, never PAC URLs or credentials.
  try {
    const route = await session.defaultSession.resolveProxy('https://chatgpt.com')
    const match = /^PROXY ((?:127\.0\.0\.1|localhost):\d+)(?:;|$)/i.exec(route)
    if (match) proxy = 'http://' + match[1]
  } catch {}

  initService({
    home: app.getPath('userData'),
    proxy,
    notify,
    display(type, mini, zoom) {
      small = mini
      scale = zoom
      if (type === 'main') showMain()
      else if (type === 'widget') toggleWidget()
      else sizeWidget()
      return !!widget
    },
    open: async () =>
      (
        await dialog.showOpenDialog(main!, {
          title: '选择项目目录',
          properties: ['openDirectory', 'createDirectory'],
        })
      ).filePaths[0],
    reveal: (path) => shell.openPath(path),
    encrypt: async (key) => {
      if (
        !(await safeStorage.isAsyncEncryptionAvailable()) ||
        (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')
      )
        throw Error('系统安全存储不可用，已拒绝保存')
      return safeStorage.encryptStringAsync(key)
    },
    decrypt: async (b) => (await safeStorage.decryptStringAsync(b)).result,
    transport: (url, init) => session.defaultSession.fetch(url, { ...init, credentials: 'omit' }),
    failure: () => dialog.showErrorBox('OmniTeam', '本地数据保存失败，请检查磁盘空间。'),
    finished: () => {
      if (quitting) app.quit()
    },
  })
  scale = snapshot().scale
  session.defaultSession.setPermissionRequestHandler((_, __, cb) => cb(false))
  session.defaultSession.setPermissionCheckHandler(() => false)
  session.defaultSession.on('will-download', (e) => e.preventDefault())
  ipcMain.handle('state', (e) => {
    trusted(e)
    return snapshot(e.sender === widget?.webContents)
  })

  ipcMain.handle('act', (e, type, data) => {
    trusted(e)
    return dispatch(e.sender === widget?.webContents, type, data)
  })
  main = windowFor()
  main.on('close', (e) => {
    if (active() && !quitting) {
      e.preventDefault()
      main?.hide()
      if (!widget) void dispatch(false, 'widget', null)
    }
  })
  main.on('closed', () => {
    main = undefined
    widget?.close()
  })
}
app.setName('OmniTeam')
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', showMain)
  app.on('before-quit', (e) => {
    quitting = true
    if (shutdown()) e.preventDefault()
  })
  app.on('window-all-closed', () => app.quit())
  app.on('will-quit', () => closeDatabase())
  void app
    .whenReady()
    .then(init)
    .catch((e) => {
      dialog.showErrorBox('OmniTeam', String(e))
      app.quit()
    })
}
