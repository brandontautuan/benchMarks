const {
  app,
  BrowserWindow,
  ipcMain,
  Tray,
  Menu,
  nativeImage,
  nativeTheme,
} = require('electron');
const path = require('path');
const monitor = require('./monitor');

nativeTheme.themeSource = 'dark';

let mainWindow = null;
let tray = null;
let benchmarkRunning = false;

const isDev = !app.isPackaged;

function getAssetPath(...segments) {
  return path.join(__dirname, '..', 'assets', ...segments);
}

function createTrayIcon() {
  const iconPath = getAssetPath('trayTemplate.png');
  let icon = nativeImage.createFromPath(iconPath);
  if (icon.isEmpty()) {
    icon = nativeImage.createEmpty();
  } else {
    icon = icon.resize({ width: 18, height: 18 });
    icon.setTemplateImage(true);
  }
  return icon;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 960,
    minHeight: 640,
    title: 'Pulse Monitor',
    backgroundColor: '#0a0e14',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 16, y: 18 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'src', 'index.html'));

  if (isDev) {
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  }

  mainWindow.on('close', (event) => {
    if (!app.isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
}

function createTray() {
  tray = new Tray(createTrayIcon());
  tray.setToolTip('Pulse Monitor');

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Show Pulse Monitor',
      click: () => showWindow(),
    },
    {
      label: 'Run Benchmarks',
      click: () => {
        showWindow();
        mainWindow?.webContents.send('benchmark:request');
      },
    },
    { type: 'separator' },
    {
      label: 'Launch at Login',
      type: 'checkbox',
      checked: app.getLoginItemSettings().openAtLogin,
      click: (menuItem) => {
        app.setLoginItemSettings({ openAtLogin: menuItem.checked });
      },
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        app.isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);
  tray.on('click', () => showWindow());
  tray.on('double-click', () => showWindow());
}

function showWindow() {
  if (!mainWindow) createWindow();
  mainWindow.show();
  mainWindow.focus();
}

function setupIpc() {
  ipcMain.handle('monitor:get-snapshot', () => monitor.getSnapshot());

  ipcMain.handle('benchmark:run', async () => {
    if (benchmarkRunning) return { error: 'Benchmark already running' };
    benchmarkRunning = true;
    try {
      const result = await monitor.runBenchmarks((progress) => {
        mainWindow?.webContents.send('benchmark:progress', progress);
      });
      return result;
    } finally {
      benchmarkRunning = false;
    }
  });

  ipcMain.handle('settings:get', () => ({
    launchAtLogin: app.getLoginItemSettings().openAtLogin,
    platform: process.platform,
    version: app.getVersion(),
  }));

  ipcMain.handle('settings:launch-at-login', (_event, enabled) => {
    app.setLoginItemSettings({ openAtLogin: enabled });
    return app.getLoginItemSettings().openAtLogin;
  });

  ipcMain.on('app:quit', () => {
    app.isQuitting = true;
    app.quit();
  });

  ipcMain.on('app:show', () => showWindow());
}

app.whenReady().then(() => {
  createWindow();
  createTray();
  setupIpc();

  monitor.startPolling((snapshot) => {
    mainWindow?.webContents.send('monitor:update', snapshot);
  });

  if (!app.getLoginItemSettings().openAtLogin && app.isPackaged) {
    app.setLoginItemSettings({ openAtLogin: true });
  }
});

app.on('before-quit', () => {
  app.isQuitting = true;
  monitor.stopPolling();
});

app.on('window-all-closed', () => {
  // Keep running in tray on macOS
});

app.on('activate', () => {
  showWindow();
});

app.setAboutPanelOptions({
  applicationName: 'Pulse Monitor',
  applicationVersion: app.getVersion(),
  copyright: 'Local system monitor',
});
