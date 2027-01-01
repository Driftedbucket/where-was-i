const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, session: webSession, shell } = require('electron');
const { createRecents } = require('../core/recents');
const { folderFrom } = require('./args');
const { registerIpc } = require('./ipc');
const { createOpeners } = require('./open');
const { createSession } = require('./session');

const ROOT = path.join(__dirname, '..', '..');
const PAGE = path.join(ROOT, 'src', 'renderer', 'index.html');
const ICON = path.join(ROOT, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon-512.png');
const APP_ID = 'com.wherewasi.app'; // must match build.appId
const DEMO = process.argv.includes('--demo');
const SHOT = process.argv.find((arg) => arg.startsWith('--screenshot='));

let win = null;
let session = null;
let asked = folderFrom(process.argv, { packaged: app.isPackaged, cwd: process.cwd() });

async function pickFolder() {
  const picked = await dialog.showOpenDialog(win, { title: 'Open a project', properties: ['openDirectory'] });
  return picked.canceled ? null : picked.filePaths[0] || null;
}

// The parts a session is made of. In the demo none of them touches anything real.
function parts() {
  if (DEMO) {
    const { createDemoParts } = require('./demo-mode');
    return createDemoParts(require('../core/demo').createDemoWorld({ now: Date.now() }));
  }
  return {
    locate: require('../core/locate').locate,
    readBriefing: require('../core/briefing').readBriefing,
    recents: createRecents({ file: path.join(app.getPath('userData'), 'shelf.json') }),
    openers: createOpeners({ openPath: shell.openPath, showItem: shell.showItemInFolder }),
    pickFolder,
  };
}

function send(state) {
  if (win && !win.isDestroyed()) win.webContents.send('state', state);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 760,
    minHeight: 560,
    title: 'where-was-i',
    backgroundColor: '#1a1220',
    icon: ICON,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.on('focus', () => session.wake());
  win.on('closed', () => { win = null; });
  win.loadFile(PAGE).catch((err) => console.error('where-was-i: window did not load:', err.message));
}

// Dev aid for README images and smoke tests: captures the window after a while, then quits.
// WHERE_WAS_I_SCRIPT runs in the page first, to bring the window into the wanted state.
function scheduleScreenshot(file) {
  const delay = Number(process.env.WHERE_WAS_I_SHOT_DELAY) || 4000;
  const script = process.env.WHERE_WAS_I_SCRIPT;
  win.webContents.on('console-message', (event) => console.log('window:', event.message));
  if (script) setTimeout(() => win.webContents.executeJavaScript(script).catch(console.error), delay / 2);
  setTimeout(async () => {
    try {
      fs.writeFileSync(file, (await win.webContents.capturePage()).toPNG());
      app.quit();
    } catch (err) {
      console.error('where-was-i: no screenshot:', err.message);
      app.exit(1);
    }
  }, delay);
}

function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function openAsked() {
  if (asked) session.openPath(asked);
  asked = null;
}

function start() {
  // macOS needs its menu for quitting, copying and pasting. Elsewhere the window does without.
  if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
  if (app.dock && !app.isPackaged && fs.existsSync(ICON)) app.dock.setIcon(ICON);
  webSession.defaultSession.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  webSession.defaultSession.setPermissionCheckHandler(() => false);

  session = createSession({ ...parts(), copy: (text) => clipboard.writeText(text), onUpdate: send, home: os.homedir() });
  registerIpc({
    handle: (channel, listener) => ipcMain.handle(channel, listener),
    session,
    contents: () => (win && !win.isDestroyed() ? win.webContents : null),
    page: PAGE,
  });
  createWindow();
  if (SHOT) scheduleScreenshot(path.resolve(SHOT.slice('--screenshot='.length)));
  session.checkShelf();
  openAsked();
}

if (process.platform === 'win32') app.setAppUserModelId(APP_ID);

// Windows stops painting covered windows, and a capture would then wait forever.
if (SHOT) app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

// One window for all: a second start hands its folder to the first and goes away.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv, cwd) => {
    asked = folderFrom(argv, { packaged: app.isPackaged, cwd }) || asked;
    if (!session) return; // start() picks it up
    showWindow();
    openAsked();
  });
  app.whenReady().then(start).catch((err) => {
    dialog.showErrorBox('where-was-i', `The app could not start.\n\n${err.message}`);
    app.exit(1);
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => { if (session) session.stop(); });
}
