import { app, BrowserWindow, Menu, MenuItemConstructorOptions, shell, dialog, nativeImage } from 'electron';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { logger } from './utils/logger';
import { PathManager } from './utils/paths';
import { registerFilesystemIpc } from './ipc/filesystem';
import { registerRecordingIpc } from './ipc/recording';
import { registerSystemIpc } from './ipc/system';
import { registerDevicesIpc } from './ipc/devices';
import { registerWindowIpc } from './ipc/window';
import { filesystemService } from './services/filesystemService';
import { recordingService } from './services/recordingService';
import { VITE_DEV_SERVER_URL } from '../shared/devServerConfig';

// Configure Linux/Ubuntu desktop application identity before app 'ready'
app.setName('Camera Recorder');
if (process.platform === 'linux' && typeof app.setDesktopName === 'function') {
  app.setDesktopName('camera-recorder.desktop');
}

// Packaged builds (e.g. .deb / AppImage) are ALWAYS production regardless of NODE_ENV
const isDev = !app.isPackaged && process.env.NODE_ENV !== 'production';
let mainWindow: BrowserWindow | null = null;

// Determine directory paths safely for CommonJS (.cjs) and ESM
const getDirname = () => {
  if (typeof __dirname !== 'undefined') {
    return __dirname;
  }
  try {
    return path.dirname(fileURLToPath(import.meta.url));
  } catch {
    return process.cwd();
  }
};

const currentDir = getDirname();

function createApplicationMenu(): void {
  const isMac = process.platform === 'darwin';

  const template: MenuItemConstructorOptions[] = [
    {
      label: 'File',
      submenu: [
        {
          label: 'New Recording',
          accelerator: 'CmdOrCtrl+N',
          click: () => {
            mainWindow?.webContents.send('menu:action', 'navigate:recorder');
          },
        },
        {
          label: 'Open Recordings Folder',
          accelerator: 'CmdOrCtrl+O',
          click: async () => {
            const storagePath = PathManager.getStoragePath();
            await shell.openPath(storagePath);
          },
        },
        {
          label: 'Change Storage Directory...',
          click: async () => {
            await filesystemService.chooseDirectory(mainWindow);
            mainWindow?.webContents.send('menu:action', 'refresh:storage');
          },
        },
        { type: 'separator' },
        {
          label: 'Settings',
          accelerator: 'CmdOrCtrl+,',
          click: () => {
            mainWindow?.webContents.send('menu:action', 'navigate:settings');
          },
        },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Dashboard',
          click: () => mainWindow?.webContents.send('menu:action', 'navigate:dashboard'),
        },
        {
          label: 'Camera Studio',
          click: () => mainWindow?.webContents.send('menu:action', 'navigate:camera'),
        },
        {
          label: 'Audio Studio',
          click: () => mainWindow?.webContents.send('menu:action', 'navigate:audio'),
        },
        {
          label: 'Recorder Studio',
          click: () => mainWindow?.webContents.send('menu:action', 'navigate:recorder'),
        },
        {
          label: 'Recordings Library',
          click: () => mainWindow?.webContents.send('menu:action', 'navigate:recordings'),
        },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'About Camera Recorder',
          click: () => {
            dialog.showMessageBox(mainWindow ?? undefined, {
              type: 'info',
              title: 'About Camera Recorder',
              message: 'Ubuntu Camera & Audio Recorder',
              detail: `Version: ${app.getVersion() || '1.0.0'}\nTarget: Ubuntu Linux / Desktop\nArchitecture: ${process.arch}\nElectron & React Desktop Application`,
              buttons: ['OK'],
            });
          },
        },
        {
          label: 'Ubuntu Documentation & Help',
          click: async () => {
            await shell.openExternal('https://ubuntu.com');
          },
        },
      ],
    },
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

function resolveAppIcon(): Electron.NativeImage | undefined {
  const appPath = app.getAppPath();
  const baseDirs = [
    appPath,
    path.join(currentDir, '..'),
    process.resourcesPath || '',
    process.cwd(),
  ].filter(Boolean);

  const relativeIconPaths = [
    path.join('build', 'icons', '512x512.png'),
    path.join('build', 'icons', 'icon.png'),
    path.join('build', 'icons', '256x256.png'),
    path.join('assets', 'Icon.png'),
    path.join('public', 'icon.png'),
  ];

  for (const baseDir of baseDirs) {
    for (const relPath of relativeIconPaths) {
      const candidate = path.join(baseDir, relPath);
      if (fs.existsSync(candidate)) {
        const image = nativeImage.createFromPath(candidate);
        if (!image.isEmpty()) {
          logger.info('Electron', `Resolved window icon: ${candidate}`);
          return image;
        }
      }
    }
  }

  logger.warn('Electron', 'Could not resolve application icon from build/icons or assets.');
  return undefined;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showLoadErrorScreen(win: BrowserWindow, heading: string, details: string): void {
  if (win.isDestroyed()) return;

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Camera Recorder - Startup Error</title>
  <style>
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Ubuntu, sans-serif;
      background: #0c0f14;
      color: #e5e7eb;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      padding: 24px;
      box-sizing: border-box;
    }
    .card {
      max-width: 620px;
      width: 100%;
      background: #141922;
      border: 1px solid #2b3445;
      border-radius: 12px;
      padding: 28px;
      box-shadow: 0 20px 50px rgba(0, 0, 0, 0.5);
    }
    .badge {
      display: inline-block;
      font-size: 12px;
      font-weight: 600;
      color: #fca5a5;
      background: rgba(127, 29, 29, 0.35);
      border: 1px solid rgba(239, 68, 68, 0.35);
      border-radius: 6px;
      padding: 4px 10px;
      margin-bottom: 14px;
    }
    h1 { margin: 0 0 10px; font-size: 20px; color: #ffffff; }
    pre {
      background: #0b0e13;
      border: 1px solid #232a37;
      border-radius: 8px;
      padding: 14px;
      font-size: 12px;
      line-height: 1.5;
      white-space: pre-wrap;
      word-break: break-word;
      color: #cbd5e1;
      margin: 14px 0 0;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">Electron Startup Error</div>
    <h1>${escapeHtml(heading)}</h1>
    <pre>${escapeHtml(details)}</pre>
  </div>
</body>
</html>`;

  win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`).catch((err) => {
    logger.error('Electron', `Failed to display fallback error screen: ${err}`);
  });

  if (!win.isVisible()) {
    win.show();
  }
}

async function createWindow(): Promise<BrowserWindow> {
  logger.info('Electron', `Creating BrowserWindow (mode: ${isDev ? 'development' : 'production'}, packaged: ${app.isPackaged})`);

  // Preload path resolution supporting both .cjs and .js
  const preloadCandidates = [
    path.join(currentDir, 'preload.cjs'),
    path.join(currentDir, 'preload.js'),
    path.join(app.getAppPath(), 'dist-electron', 'preload.cjs'),
    path.join(process.cwd(), 'dist-electron', 'preload.cjs'),
  ];
  const preloadPath = preloadCandidates.find((p) => fs.existsSync(p)) || path.join(currentDir, 'preload.cjs');
  logger.info('Electron', `Using preload script: ${preloadPath}`);

  const appIcon = resolveAppIcon();

  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#0c0f14',
    title: 'Camera Recorder',
    icon: appIcon,
    show: false, // Show once ready-to-show to prevent white flash
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) {
      win.show();
      logger.info('Electron', 'Main window created and displayed');
    }
  });

  // When the window is closed, ensure cleanup and quit the application immediately
  win.on('closed', () => {
    logger.info('Electron', 'Main window closed event received.');
    mainWindow = null;
    app.quit();
  });

  // Handle renderer crash
  win.webContents.on('render-process-gone', (_event, details) => {
    logger.error('Electron', `Renderer process crashed: ${details.reason} (exitCode: ${details.exitCode})`);
  });

  let devLoadExhausted = false;

  // Handle main-frame navigation / load failures (ignore benign ERR_ABORTED -3)
  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) {
      return;
    }
    logger.error('Electron', `Main frame failed to load (${errorCode}): ${errorDescription} [${validatedURL}]`);
    if (!isDev || devLoadExhausted) {
      showLoadErrorScreen(
        win,
        'Application Failed to Load',
        `Target: ${validatedURL}\nError (${errorCode}): ${errorDescription}`
      );
    }
  });

  // Load Vite dev server in development or packaged dist/index.html in production
  if (isDev) {
    const devUrl = process.env.VITE_DEV_SERVER_URL || VITE_DEV_SERVER_URL;
    logger.info('Electron', `Loading Vite development server: ${devUrl}`);

    const loadDevServer = async (attemptsLeft = 3): Promise<void> => {
      if (win.isDestroyed()) return;
      try {
        await win.loadURL(devUrl);
        logger.info('Electron', `Vite dev server loaded successfully: ${devUrl}`);
      } catch (err) {
        if (attemptsLeft > 0) {
          logger.warn('Electron', `Vite server not ready at ${devUrl}, retrying in 500ms... (${attemptsLeft} attempts left)`);
          await new Promise((resolve) => setTimeout(resolve, 500));
          return loadDevServer(attemptsLeft - 1);
        }
        devLoadExhausted = true;
        const message = err instanceof Error ? err.message : String(err);
        logger.error('Electron', `Failed to load Vite dev server at ${devUrl}: ${message}`);
        showLoadErrorScreen(
          win,
          'Vite Development Server Unavailable',
          `Could not connect to ${devUrl}.\n\n${message}\n\nStart both Vite and Electron together using:\n  npm run electron:dev`
        );
      }
    };

    void loadDevServer();
  } else {
    const prodCandidates = [
      path.join(currentDir, '../dist/index.html'),
      path.join(app.getAppPath(), 'dist', 'index.html'),
    ];
    const indexPath = prodCandidates.find((p) => fs.existsSync(p)) || prodCandidates[0];
    logger.info('Electron', `Loading production build: ${indexPath}`);

    if (!fs.existsSync(indexPath)) {
      const missingMsg = `Packaged React build not found at: ${indexPath}`;
      logger.error('Electron', missingMsg);
      showLoadErrorScreen(
        win,
        'Production Frontend Missing',
        `${missingMsg}\n\nRun "npm run build" before launching or packaging Electron.`
      );
    } else {
      win.loadFile(indexPath).catch((err) => {
        const message = err instanceof Error ? err.message : String(err);
        logger.error('Electron', `Failed to load production index.html (${indexPath}): ${message}`);
        showLoadErrorScreen(
          win,
          'Failed to Load Production Application',
          `Path: ${indexPath}\n\n${message}`
        );
      });
    }
  }

  return win;
}

// Ensure single instance lock
const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  logger.warn('Electron', 'Another instance is already running. Quitting.');
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    logger.info('Electron', `Application starting on ${process.platform} (${process.arch})`);

    // Register all IPC handlers
    registerFilesystemIpc();
    registerRecordingIpc();
    registerSystemIpc();
    registerDevicesIpc();
    registerWindowIpc();

    // Create window & menu
    createApplicationMenu();
    mainWindow = await createWindow();

    app.on('activate', async () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        mainWindow = await createWindow();
      }
    });
  });

  // When all windows are closed, ensure the entire app process exits immediately
  app.on('window-all-closed', () => {
    logger.info('Electron', 'All windows closed. Quitting application process.');
    app.quit();
  });

  // Cleanup hooks to ensure no background threads or timers linger
  app.on('before-quit', () => {
    logger.info('Electron', 'Application before-quit. Cleaning up active sessions.');
    try {
      recordingService.stopRecording();
    } catch {
      // safe fallback
    }
  });

  app.on('will-quit', () => {
    logger.info('Electron', 'Application will-quit. Exiting process.');
    // Unref short timer to guarantee process terminates without hanging on open sockets/handles
    setTimeout(() => {
      process.exit(0);
    }, 50).unref();
  });
}

// OS process signal safety to guarantee process termination
process.on('SIGINT', () => {
  logger.info('Electron', 'Process received SIGINT. Exiting cleanly.');
  app.quit();
  process.exit(0);
});

process.on('SIGTERM', () => {
  logger.info('Electron', 'Process received SIGTERM. Exiting cleanly.');
  app.quit();
  process.exit(0);
});

// Global process error safety
process.on('uncaughtException', (error) => {
  logger.error('Electron', `Uncaught Exception in Main: ${error.stack || error}`);
});

process.on('unhandledRejection', (reason) => {
  logger.error('Electron', `Unhandled Rejection in Main: ${reason}`);
});
