const { app, BrowserWindow, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { connectDatabase, disconnectDatabase, buildUri } = require('../db/connection');
const { migrateLegacyDataIfNeeded } = require('../db/migrateLegacyMongo');
const { backfillLedgerIfNeeded } = require('../db/backfillLedger');
const { registerIpcHandlers } = require('./ipcHandlers');
const appStateService = require('../db/services/appStateService');
const { ensureCounterSeeded } = require('../db/services/counterSeedService');

let mainWindow = null;

/** Where all shop data lives on disk — one folder, everything inside it. */
function getDataRoot() {
  return path.join(app.getPath('userData'), 'JewellersBillingData');
}
function getPdfRoot() {
  return path.join(getDataRoot(), 'PDFs');
}
function getBackupRoot() {
  return path.join(getDataRoot(), 'Backups');
}

async function createWindow() {
  let bounds = { width: 1280, height: 800, x: undefined, y: undefined, isMaximized: false };
  try {
    const state = await appStateService.getState();
    if (state.windowBounds) bounds = { ...bounds, ...state.windowBounds };
  } catch (e) {
    console.error('[main] could not load saved window bounds, using defaults', e);
  }

  mainWindow = new BrowserWindow({
    width: bounds.width,
    height: bounds.height,
    x: bounds.x ?? undefined,
    y: bounds.y ?? undefined,
    minWidth: 1000,
    minHeight: 650,
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  if (bounds.isMaximized) mainWindow.maximize();

  await mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  mainWindow.show();

  // Persist window bounds continuously so the app truly "reopens where you left it".
  const saveBounds = async () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const isMaximized = mainWindow.isMaximized();
    const b = mainWindow.getBounds();
    try {
      await appStateService.saveState({ windowBounds: { ...b, isMaximized } });
    } catch (e) {
      console.error('[main] failed to save window bounds', e);
    }
  };
  mainWindow.on('resize', saveBounds);
  mainWindow.on('move', saveBounds);
  mainWindow.on('close', saveBounds);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

/**
 * MongoDB is now a real, separately-installed Windows service — unlike the
 * old app-managed embedded mongod, it can genuinely be "not running" (not
 * installed yet, or the service just hasn't started). Rather than the app
 * silently failing to open, this shows a clear, actionable dialog with a
 * Retry (re-attempts the connection) and Quit option.
 */
async function connectWithSetupGuard() {
  while (true) {
    try {
      await connectDatabase();
      return;
    } catch (e) {
      console.error('[main] Could not connect to MongoDB', e);
      const { response } = await dialog.showMessageBox({
        type: 'error',
        title: 'MongoDB Not Found',
        message: 'This app could not connect to MongoDB at ' + buildUri(),
        detail:
          'MongoDB Community Server does not appear to be installed or running on this PC.\n\n' +
          'To fix this:\n' +
          '1. Install MongoDB Community Server from mongodb.com/try/download/community\n' +
          '2. During setup, make sure "Install MongoDB as a Service" is checked\n' +
          '3. Once installed it starts automatically — click Retry below\n\n' +
          'See SETUP.md (in the app folder) for step-by-step instructions.',
        buttons: ['Retry', 'Quit'],
        defaultId: 0,
        cancelId: 1
      });
      if (response === 1) {
        app.quit();
        return Promise.reject(e);
      }
      // loop back and retry
    }
  }
}

app.whenReady().then(async () => {
  fs.mkdirSync(getDataRoot(), { recursive: true });
  fs.mkdirSync(getPdfRoot(), { recursive: true });
  fs.mkdirSync(getBackupRoot(), { recursive: true });

  await connectWithSetupGuard();

  try {
    await migrateLegacyDataIfNeeded(app.getPath('userData'));
  } catch (e) {
    console.error('[main] Legacy data migration failed — old data left untouched, app continues with the real MongoDB service.', e);
  }

  try {
    await backfillLedgerIfNeeded();
  } catch (e) {
    console.error('[main] Ledger backfill failed — existing bills may not show correct Current Due until this succeeds on a later launch.', e);
  }

  await ensureCounterSeeded();

  registerIpcHandlers({
    getPdfRoot,
    getBackupRoot,
    getMainWindow: () => mainWindow,
    dialog,
    shell
  });

  await createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', async () => {
  await disconnectDatabase();
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', async () => {
  await disconnectDatabase();
});
