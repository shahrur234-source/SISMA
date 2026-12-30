'use strict';

const path = require('node:path');
const { app, BrowserWindow, Menu, shell, session, dialog } = require('electron');

const APP_ID = 'org.hijratulfata.sisma.desktop';
const APP_URL = process.env.SISMA_APP_URL || 'https://sisma.shahrur234.workers.dev';
const ICON_PATH = path.join(
  __dirname,
  'assets',
  process.platform === 'win32' ? 'icon.ico' : 'icon.png'
);
const OFFLINE_PATH = path.join(__dirname, 'assets', 'offline.html');

const INTERNAL_HOST_PATTERNS = [
  /^sisma\.shahrur234\.workers\.dev$/i,
  /\.workers\.dev$/i,
  /\.pages\.dev$/i,
  /^sisma-six\.vercel\.app$/i,
  /\.vercel\.app$/i,
  /^accounts\.google\.com$/i,
  /^accounts\.youtube\.com$/i,
  /^oauth2\.googleapis\.com$/i,
  /\.firebaseapp\.com$/i,
  /\.web\.app$/i,
  /\.run\.app$/i,
];

const OAUTH_POPUP_HOSTS = [
  /^accounts\.google\.com$/i,
  /\.firebaseapp\.com$/i,
  /\.web\.app$/i,
  /^sisma\.shahrur234\.workers\.dev$/i,
  /\.workers\.dev$/i,
  /\.pages\.dev$/i,
];

function isAllowedInAppUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'file:') return true;
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    return INTERNAL_HOST_PATTERNS.some((re) => re.test(parsed.hostname));
  } catch {
    return false;
  }
}

function isOAuthPopupUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    return OAUTH_POPUP_HOSTS.some((re) => re.test(parsed.hostname));
  } catch {
    return false;
  }
}

function buildMinimalMenu(getMainWindow) {
  const template = [
    {
      label: 'SISMA',
      submenu: [
        {
          label: 'Muat Ulang',
          accelerator: 'CmdOrCtrl+R',
          click: () => {
            const win = getMainWindow();
            if (win) win.reload();
          },
        },
        {
          label: 'Kembali ke Beranda',
          click: () => {
            const win = getMainWindow();
            if (win) void win.loadURL(APP_URL);
          },
        },
        {
          label: 'Cetak Halaman',
          accelerator: 'CmdOrCtrl+P',
          click: () => {
            const win = getMainWindow();
            if (win) win.webContents.print();
          },
        },
        { type: 'separator' },
        {
          label: 'Layar Penuh',
          accelerator: 'F11',
          click: () => {
            const win = getMainWindow();
            if (win) win.setFullScreen(!win.isFullScreen());
          },
        },
        { type: 'separator' },
        { label: 'Keluar', role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo', label: 'Urungkan' },
        { role: 'redo', label: 'Ulangi' },
        { type: 'separator' },
        { role: 'cut', label: 'Potong' },
        { role: 'copy', label: 'Salin' },
        { role: 'paste', label: 'Tempel' },
        { role: 'selectAll', label: 'Pilih Semua' },
      ],
    },
    {
      label: 'Tampilan',
      submenu: [
        { role: 'resetZoom', label: 'Zoom Normal' },
        { role: 'zoomIn', label: 'Perbesar' },
        { role: 'zoomOut', label: 'Perkecil' },
      ],
    },
  ];
  return Menu.buildFromTemplate(template);
}

let mainWindow = null;

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 620,
    title: "SISMA | Majlis Maulid Wat Ta'lim Hijratulfata",
    icon: ICON_PATH,
    backgroundColor: '#0470CC',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
    }
  });

  // Handle Google OAuth popups in-app, and external links (WhatsApp, IG, TikTok, mailto) in OS browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isOAuthPopupUrl(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 680,
          autoHideMenuBar: true,
          parent: mainWindow || undefined,
          modal: false,
          icon: ICON_PATH,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
          },
        },
      };
    }
    if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('mailto:')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  // Keep navigation inside allowed SISMA / Google Auth domains
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (!isAllowedInAppUrl(targetUrl)) {
      event.preventDefault();
      if (
        targetUrl.startsWith('http://') ||
        targetUrl.startsWith('https://') ||
        targetUrl.startsWith('mailto:')
      ) {
        void shell.openExternal(targetUrl);
      }
    }
  });

  // Graceful offline fallback if user launches without internet
  mainWindow.webContents.on('did-fail-load', (_event, errorCode, _errorDesc, validatedUrl, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return;
    if (validatedUrl.startsWith('file://')) return;
    void mainWindow?.loadFile(OFFLINE_PATH);
  });

  // Keyboard shortcut F5 to reload even with hidden menu bar
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F5') {
      event.preventDefault();
      if (mainWindow) {
        const cur = mainWindow.webContents.getURL();
        if (cur.startsWith('file://')) {
          void mainWindow.loadURL(APP_URL);
        } else {
          mainWindow.reload();
        }
      }
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Ensure standard notification permission is allowed cleanly
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    if (permission === 'notifications' || permission === 'clipboard-sanitized-write') {
      callback(true);
      return;
    }
    callback(false);
  });

  void mainWindow.loadURL(APP_URL);
}

// Allow only a single instance of SISMA Desktop
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.setAppUserModelId(APP_ID);
  app.setName('SISMA');

  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(buildMinimalMenu(() => mainWindow));
    createMainWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('certificate-error', (event, _wc, url, _err, _cert, callback) => {
    // Always enforce valid TLS certificates for production security
    event.preventDefault();
    callback(false);
    dialog.showErrorBox(
      'Koneksi Tidak Aman',
      `Sertifikat keamanan untuk ${url} tidak valid. Periksa tanggal/jam komputer atau jaringan Anda.`
    );
  });
}
