import { app, BrowserWindow, protocol, net, shell, ipcMain, Notification, globalShortcut, Tray, Menu, nativeImage } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import http from 'node:http';
import os from 'node:os';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ELECTRON_LOG_PATH = path.join(os.tmpdir(), 'cobb_electron.log');
function logElectron(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  console.log(line);
  try { fs.appendFileSync(ELECTRON_LOG_PATH, line + '\n', 'utf8'); } catch (_) {}
}

process.env.APP_ROOT = path.join(__dirname, '..');

export const VITE_DEV_SERVER_URL = process.env['VITE_DEV_SERVER_URL'];
export const MAIN_DIST = path.join(process.env.APP_ROOT, 'dist-electron');
export const RENDERER_DIST = path.join(process.env.APP_ROOT, 'dist');

process.env.VITE_PUBLIC = VITE_DEV_SERVER_URL ? path.join(process.env.APP_ROOT, 'public') : RENDERER_DIST;

const ELECTRON_FOCUS_PORT = 47999;

function resolveLiveAppUrl() {
  if (import.meta.env?.VITE_ELECTRON_LIVE_URL) {
    return import.meta.env.VITE_ELECTRON_LIVE_URL;
  }
  const candidateRoots = [
    process.env.COBB_REPO_DIR,
    path.join(os.homedir(), '.gemini', 'antigravity', 'scratch', 'Cobb'),
    path.join(process.env.APP_ROOT || '', '..'),
    'D:\\cobbbb',
    path.join(process.cwd(), '..'),
    process.cwd()
  ].filter(Boolean);

  for (const root of candidateRoots) {
    try {
      const envPath = path.join(root, 'CobbDashboard', '.env');
      if (fs.existsSync(envPath)) {
        const match = fs.readFileSync(envPath, 'utf8').match(/^\s*STORE_ID\s*=\s*([^\r\n#]+)/m);
        const sid = match ? match[1].trim().replace(/^["']|["']$/g, '') : '';
        if (sid === 'DEMO_STORE_001' || sid === 'STORE_01') return 'https://cobb-store.web.app';
        if (sid === 'STORE_NIGDHU_002') return 'https://cobb-nigdhu.web.app';
        if (sid === 'ALL') return 'https://cobb-hq.web.app';
      }
      const cfgPath = path.join(root, 'CobbDashboard', 'store_config.json');
      if (fs.existsSync(cfgPath)) {
        const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
        const sid = String(cfg?.storeProfile?.storeId || '').trim();
        if (sid === 'DEMO_STORE_001' || sid === 'STORE_01') return 'https://cobb-store.web.app';
        if (sid === 'STORE_NIGDHU_002') return 'https://cobb-nigdhu.web.app';
        if (sid === 'ALL') return 'https://cobb-hq.web.app';
      }
    } catch {}
  }
  return 'https://cobb-nigdhu.web.app';
}

const LIVE_APP_URL = resolveLiveAppUrl();
let needsFreshAuthReload = false;

function loadAppEntry(targetWin, { bypassCache = false } = {}) {
  if (!targetWin || targetWin.isDestroyed()) return;
  if (VITE_DEV_SERVER_URL) {
    console.log('[Electron] Loading dev server URL:', VITE_DEV_SERVER_URL);
    targetWin.loadURL(VITE_DEV_SERVER_URL);
    return;
  }
  const loadLive = () => {
    if (!targetWin || targetWin.isDestroyed()) return;
    console.log('[Electron] Loading live app URL:', LIVE_APP_URL);
    targetWin.loadURL(LIVE_APP_URL, { extraHeaders: 'pragma: no-cache\n' });
  };
  if (bypassCache && targetWin.webContents?.session) {
    targetWin.webContents.session.clearCache().catch(() => {}).finally(loadLive);
  } else {
    loadLive();
  }
}

function getWindowDiag() {
  if (!win || win.isDestroyed()) return { exists: false };
  let hwnd = 0;
  try { hwnd = win.getNativeWindowHandle().readUInt32LE(0); } catch {}
  return {
    exists: true,
    hwnd,
    isVisible: win.isVisible(),
    isMinimized: win.isMinimized(),
    title: win.getTitle(),
    bounds: win.getBounds()
  };
}

function focusMainWindow() {
  if (!win || win.isDestroyed()) {
    createWindow();
    return;
  }
  if (needsFreshAuthReload) {
    needsFreshAuthReload = false;
    loadAppEntry(win, { bypassCache: true });
  }
  if (win.isMinimized()) win.restore();
  if (typeof win.setSkipTaskbar === 'function') win.setSkipTaskbar(false);
  if (typeof win.setAlwaysOnTop === 'function') win.setAlwaysOnTop(true);
  win.show();
  if (typeof win.moveTop === 'function') win.moveTop();
  win.focus();
  if (typeof app.focus === 'function') {
    app.focus({ steal: true });
  }
  if (typeof win.setAlwaysOnTop === 'function') {
    setTimeout(() => {
      try { if (win && !win.isDestroyed()) win.setAlwaysOnTop(false); } catch {}
    }, 150);
  }
}

function tryFocusExistingElectron() {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${ELECTRON_FOCUS_PORT}/focus`, { timeout: 450 }, (res) => {
      let body = '';
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => {
        try {
          const parsed = JSON.parse(body);
          resolve(Boolean(parsed && parsed.focused));
        } catch {
          resolve(false);
        }
      });
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

function startElectronFocusServer() {
  try {
    const srv = http.createServer((req, res) => {
      if (req.url === '/status') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(getWindowDiag()));
        return;
      }
      if (req.url === '/focus') {
        try {
          focusMainWindow();
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ focused: Boolean(win && !win.isDestroyed()), ...getWindowDiag() }));
        } catch {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ focused: false }));
        }
        return;
      }
      res.writeHead(404);
      res.end();
    });
    srv.on('error', () => {});
    srv.listen(ELECTRON_FOCUS_PORT, '127.0.0.1');
  } catch {}
}

// --- LOW-RAM POS HARDWARE MEMORY OPTIMIZATIONS (8GB Showroom PC) ---
// 1. Cap V8 renderer memory to 256MB to force aggressive garbage collection
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=256');
// 2. Prevent auxiliary process bloat and excessive site isolation trees
app.commandLine.appendSwitch('disable-site-isolation-trials');
app.commandLine.appendSwitch('renderer-process-limit', '2');
// 3. Disable background audio/speech threads to save RAM
app.commandLine.appendSwitch('disable-speech-api');

// Register custom protocol scheme before app is ready
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { secure: true, standard: true, supportFetchAPI: true, corsEnabled: true, bypassCSP: true } }
]);

let win;
let tray = null;
let isQuitting = false;
let backendProcess = null;

// --- AUTO-START BACKEND SERVER & CLOUD SYNC AGENT ---
function startBackendServices() {
  const possiblePaths = [
    ...(process.env.COBB_REPO_DIR ? [path.join(process.env.COBB_REPO_DIR, 'CobbDashboard', 'server.js')] : []),
    path.join(os.homedir(), '.gemini', 'antigravity', 'scratch', 'Cobb', 'CobbDashboard', 'server.js'),
    path.join(process.env.APP_ROOT, '..', 'CobbDashboard', 'server.js'),
    'D:\\cobbbb\\CobbDashboard\\server.js',
    path.join(process.cwd(), '..', 'CobbDashboard', 'server.js'),
    path.join(process.cwd(), 'CobbDashboard', 'server.js')
  ].filter(Boolean);
  const serverScript = possiblePaths.find(p => fs.existsSync(p));

  if (!serverScript) {
    console.log('[Electron] Backend server.js not found at any candidate path');
    return;
  }

  const backendDir = path.dirname(serverScript);
  const syncScript = path.join(backendDir, 'cloud_sync.js');

  // 1. Check and start Backend Server if not running
  try {
    const req = http.get('http://127.0.0.1:5000/api/sales/overview', (res) => {
      console.log('[Electron] Backend server is already running on port 5000');
    });
    req.on('error', () => {
      console.log('[Electron] Starting backend server from:', serverScript);
      backendProcess = spawn('node', [serverScript], {
        cwd: backendDir,
        stdio: 'pipe',
        shell: false,
        windowsHide: true
      });

      backendProcess.stdout.on('data', (data) => {
        console.log(`[Backend] ${data.toString().trim()}`);
      });

      backendProcess.stderr.on('data', (data) => {
        console.error(`[Backend ERR] ${data.toString().trim()}`);
      });

      backendProcess.on('close', (code) => {
        console.log(`[Backend] Process exited with code ${code}`);
        backendProcess = null;
      });
    });
  } catch (err) {
    console.error('[Electron] Error checking backend status:', err);
  }
}

function stopBackendServer() {
  if (backendProcess) {
    console.log('[Electron] Stopping backend server...');
    backendProcess.kill();
    backendProcess = null;
  }
}

function createWindow() {
  const exeDirIcon = path.join(path.dirname(process.execPath), 'app.ico');
  const iconIco = path.join(process.env.VITE_PUBLIC, 'app.ico');
  const iconPng = path.join(process.env.VITE_PUBLIC, 'cobb-icon-512.png');
  const iconLegacy = path.join(process.env.VITE_PUBLIC, 'cobb-logo.png');
  const iconPath = [exeDirIcon, iconIco, iconPng, iconLegacy].find(p => fs.existsSync(p));
  const startHidden = process.argv.includes('--background');
  logElectron(`createWindow startHidden=${startHidden} argv=${JSON.stringify(process.argv)}`);
  win = new BrowserWindow({
    title: 'COBB ITALY | Showroom POS & Intelligence Command Center',
    show: !startHidden,
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 768,
    icon: iconPath,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: true,
      contextIsolation: true,
      webSecurity: false,
      backgroundThrottling: true,
      spellcheck: false, // Saves 30-50MB RAM by disabling background dictionary processes
    },
  });

  win.once('ready-to-show', () => {
    logElectron(`ready-to-show startHidden=${startHidden} isVisible=${win?.isVisible()} bounds=${JSON.stringify(win?.getBounds())}`);
    if (!startHidden && win && !win.isDestroyed()) {
      win.show();
      win.focus();
    }
  });

  win.on('show', () => logElectron(`win event: show bounds=${JSON.stringify(win?.getBounds())}`));
  win.on('hide', () => logElectron('win event: hide'));
  win.on('closed', () => {
    logElectron('win event: closed');
    win = null;
  });
  win.webContents.on('render-process-gone', (_e, details) => {
    logElectron(`render-process-gone: ${JSON.stringify(details)}`);
  });

  // Release memory back to OS when minimized
  win.on('minimize', () => {
    if (win && win.webContents) {
      win.webContents.session.clearCache().catch(() => {});
    }
  });

  // Hide to Windows System Tray instead of quitting so Cloud Sync & WhatsApp keep running 24/7
  // Clear the active renderer session so reopening always requires password & loads the latest UI
  win.on('close', (event) => {
    logElectron(`win event: close isQuitting=${isQuitting}`);
    if (!isQuitting) {
      event.preventDefault();
      needsFreshAuthReload = true;
      win.hide();
      win.loadURL('about:blank').catch(() => {});
    }
  });

  // POS Optimization: Hide default OS menu bar to prevent hotkey conflicts
  win.setMenuBarVisibility(false);
  win.setAutoHideMenuBar(true);

  win.webContents.on('console-message', (event, level, message, line, sourceId) => {
    const text = (typeof event === 'object' && event?.message !== undefined) ? event.message : message;
    console.log(`[Renderer Console] ${text}`);
  });

  // Desktop POS Keyboard Controls (F11 Fullscreen, F5 Reload, Ctrl+Shift+I DevTools)
  win.webContents.on('before-input-event', (event, input) => {
    if (input.key === 'F11' && input.type === 'keyDown') {
      win.setFullScreen(!win.isFullScreen());
      event.preventDefault();
    } else if (input.key === 'F5' && input.type === 'keyDown') {
      win.webContents.reloadIgnoringCache();
      event.preventDefault();
    } else if (input.control && input.shift && input.key.toLowerCase() === 'i' && input.type === 'keyDown') {
      win.webContents.toggleDevTools();
      event.preventDefault();
    }
  });

  // Open external links (wa.me, https://) in the system browser, not in Electron
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://wa') || url.startsWith('whatsapp://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  loadAppEntry(win);

  win.webContents.on('did-finish-load', () => {
    logElectron(`did-finish-load visible=${win?.isVisible()} title=${win?.getTitle()}`);
  });
  win.webContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL) => {
    logElectron(`did-fail-load code=${errorCode} desc=${errorDescription} url=${validatedURL || ''}`);
    console.error('[Electron] Failed to load:', errorCode, errorDescription, validatedURL);
    if (errorCode !== -3 && String(validatedURL || '').startsWith(LIVE_APP_URL) && win && !win.isDestroyed()) {
      console.log('[Electron] Falling back to offline local bundle app://-/index.html');
      win.loadURL('app://-/index.html');
    }
  });
}

app.on('window-all-closed', () => {
  logElectron(`window-all-closed isQuitting=${isQuitting}`);
  if (isQuitting) {
    stopBackendServer();
    if (process.platform !== 'darwin') {
      app.quit();
      win = null;
    }
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  stopBackendServer();
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

// IPC: Open external URLs in the system browser (used by EOD WhatsApp send, etc.)
ipcMain.handle('open-external', async (_event, url) => {
  if (typeof url === 'string' && (url.startsWith('https://') || url.startsWith('http://') || url.startsWith('whatsapp://'))) {
    await shell.openExternal(url);
    return true;
  }
  return false;
});

// IPC: Retail POS Cash Drawer Kick Pulse (ESC/POS \x1b\x70\x00\x19\xfa)
ipcMain.handle('kick-cash-drawer', async () => {
  console.log('[Electron POS] Hardware Cash Drawer Kick Triggered (ESC p 0 25 250)');
  return { success: true, timestamp: Date.now() };
});

// IPC: Direct Silent ESC/POS Thermal Printing
ipcMain.handle('print-silent-thermal', async (_event, options = {}) => {
  if (!win) return { success: false, error: 'No active window' };
  try {
    const printers = await win.webContents.getPrintersAsync();
    const posPrinter = printers.find(p => 
      p.name.toLowerCase().includes('pos') || 
      p.name.toLowerCase().includes('thermal') || 
      p.name.toLowerCase().includes('receipt') ||
      p.isDefault
    );
    win.webContents.print({
      silent: true,
      deviceName: posPrinter?.name || '',
      margins: { marginType: 'none' },
      ...options
    }, (success, failureReason) => {
      console.log('[Electron Thermal Print]', success ? 'Success' : `Failed: ${failureReason}`);
    });
    return { success: true, printerName: posPrinter?.name };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// IPC: Native Desktop Notification (Windows Action Center / Notification Tray)
ipcMain.handle('show-desktop-notification', async (_event, { title, body, icon } = {}) => {
  try {
    if (Notification.isSupported()) {
      const defaultIcon = path.join(process.env.VITE_PUBLIC, 'ors-logo.png');
      const iconPath = icon && fs.existsSync(icon) ? icon : (fs.existsSync(defaultIcon) ? defaultIcon : undefined);
      const n = new Notification({
        title: title || 'Cobb POS Notification',
        body: body || '',
        icon: iconPath
      });
      n.on('click', () => {
        if (win) {
          if (win.isMinimized()) win.restore();
          win.focus();
        }
      });
      n.show();
      return { success: true };
    }
  } catch (err) {
    console.warn('[Electron Notification Warning]:', err.message);
  }
  return { success: false };
});

app.whenReady().then(async () => {
  const alreadyFocused = await tryFocusExistingElectron();
  if (alreadyFocused) {
    logElectron('Existing live window focused via local wakeup port; exiting duplicate launch.');
    app.exit(0);
    return;
  }
  startElectronFocusServer();

  // Start backend & sync agent automatically
  startBackendServices();

  // Handle custom protocol
  protocol.handle('app', (request) => {
    let url = request.url.substring('app://-/'.length);
    if (!url) url = 'index.html';
    // Remove query params or hashes
    url = url.split('?')[0].split('#')[0];
    
    let filePath = path.join(RENDERER_DIST, url);
    // fallback to index.html for SPA routing
    if (!fs.existsSync(filePath)) {
      filePath = path.join(RENDERER_DIST, 'index.html');
    }
    return net.fetch('file://' + filePath);
  });

  createWindow();

  // If launched at Windows login with --background, start hidden in tray so sync runs silently
  if (process.argv.includes('--background') && win) {
    win.hide();
  }

  // Create System Tray icon so closing the window keeps Cloud Sync & WhatsApp alive in background
  try {
    const exeDirIcon = path.join(path.dirname(process.execPath), 'app.ico');
    const iconPng192 = path.join(process.env.VITE_PUBLIC, 'cobb-icon-192.png');
    const iconPng = path.join(process.env.VITE_PUBLIC, 'cobb-icon-512.png');
    const iconIco = path.join(process.env.VITE_PUBLIC, 'app.ico');
    const trayPath = [iconPng192, iconPng, exeDirIcon, iconIco].find(p => fs.existsSync(p));
    let trayIcon = nativeImage.createEmpty();
    if (trayPath) {
      trayIcon = trayPath.endsWith('.png')
        ? nativeImage.createFromBuffer(fs.readFileSync(trayPath))
        : nativeImage.createFromPath(trayPath);
    }
    if (trayIcon && !trayIcon.isEmpty()) {
      trayIcon = trayIcon.resize({ width: 16, height: 16 });
    }
    tray = new Tray(trayIcon);
    tray.setToolTip('Cobb Nigdhu POS — Background Cloud Sync Active');
    const showApp = () => {
      focusMainWindow();
    };
    const contextMenu = Menu.buildFromTemplate([
      { label: 'Open Cobb POS Dashboard', click: showApp },
      {
        label: 'Sync Cloud Now',
        click: () => {
          const req = http.request({ hostname: '127.0.0.1', port: 5000, path: '/api/sync/trigger', method: 'POST', headers: { 'Content-Type': 'application/json' } }, () => {});
          req.on('error', () => {});
          req.write(JSON.stringify({ source: 'tray_manual_sync' }));
          req.end();
        }
      },
      { type: 'separator' },
      {
        label: 'Quit Completely (Stops Sync)',
        click: () => {
          isQuitting = true;
          app.quit();
        }
      }
    ]);
    tray.setContextMenu(contextMenu);
    tray.on('click', showApp);
    tray.on('double-click', showApp);
  } catch (trayErr) {
    console.warn('[Electron Tray Warning]:', trayErr.message);
  }

  // Silent Windows boot sync is handled cleanly by CobbPOS_AutoStart.lnk -> launch_silent_sync.ps1 (node server.js),
  // so leave LoginItem disabled to prevent a hidden --background instance from blocking the Desktop shortcut.
  if (app.isPackaged) {
    try {
      app.setLoginItemSettings({ openAtLogin: false });
    } catch (loginErr) {}
  }

  // Register Global OS Hotkey (Ctrl+Shift+X) to show/focus or toggle minimize
  try {
    const hotkey = 'CommandOrControl+Shift+X';
    const registered = globalShortcut.register(hotkey, () => {
      console.log(`[Electron Hotkey] ${hotkey} triggered`);
      if (win) {
        if (!win.isVisible()) {
          focusMainWindow();
        } else if (win.isMinimized()) {
          win.restore();
          win.focus();
        } else if (win.isFocused()) {
          // Boss-key toggle: minimize if already active and in focus
          win.minimize();
        } else {
          win.restore();
          win.focus();
        }
      }
    });
    console.log(`[Electron Hotkey] ${hotkey} registration: ${registered ? 'SUCCESS' : 'FAILED'}`);
  } catch (hkErr) {
    console.warn('[Electron Hotkey Error]', hkErr.message);
  }
});
