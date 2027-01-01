// Opening a project in the file manager, the editor or a terminal. Everything is spawned directly,
// never through a shell, so a folder name can never become a command.
const fs = require('fs');
const path = require('path');
const childProcess = require('child_process');

const LINUX_TERMINALS = ['x-terminal-emulator', 'gnome-terminal', 'konsole', 'xfce4-terminal', 'kitty', 'alacritty', 'xterm'];

function findOnPath(names, { env, platform, exists }) {
  const p = platform === 'win32' ? path.win32 : path.posix;
  // A relative entry such as . would find programs in the project itself when started from there.
  const dirs = (env.PATH || env.Path || '').split(p.delimiter).filter((dir) => p.isAbsolute(dir));
  for (const dir of dirs) {
    for (const name of names) {
      const full = p.join(dir, name);
      if (exists(full)) return full;
    }
  }
  return null;
}

// args go to VS Code as they are: a folder, or -g and a file with its line.
function editorCommand(args, { env, platform, exists }) {
  const opts = { env, platform, exists };
  if (platform === 'win32') {
    // code.cmd is a batch file, and Node will not run those without a shell. Code.exe sits next to
    // its bin folder and takes the same arguments.
    const cmd = findOnPath(['code.cmd'], opts);
    const candidates = [
      cmd && path.win32.join(path.win32.dirname(cmd), '..', 'Code.exe'),
      env.LOCALAPPDATA && path.win32.join(env.LOCALAPPDATA, 'Programs', 'Microsoft VS Code', 'Code.exe'),
    ].filter(Boolean);
    const exe = candidates.find((c) => exists(c));
    return exe ? { cmd: exe, args } : null;
  }
  const code = findOnPath(['code'], opts);
  if (code) return { cmd: code, args };
  // The app holds the same command, for those who never put it on their PATH.
  const inApp = '/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code';
  return platform === 'darwin' && exists(inApp) ? { cmd: inApp, args } : null;
}

function terminalCommand(folder, { env, platform, exists }) {
  const opts = { env, platform, exists };
  if (platform === 'win32') {
    // wt reads a ; anywhere on its command line, quoted or not, as the start of another command,
    // so a folder named `x;calc` would run calc. Such a folder gets cmd.exe, started in it.
    const wt = !folder.includes(';') && findOnPath(['wt.exe'], opts);
    if (wt) return { cmd: wt, args: ['-d', folder] };
    // Always a full path: a bare cmd.exe is looked for in the folder it starts in first.
    const cmd = env.ComSpec || path.win32.join(env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe');
    return { cmd, args: ['/K'], cwd: folder };
  }
  if (platform === 'darwin') return { cmd: 'open', args: ['-a', 'Terminal', folder] };
  const term = findOnPath(LINUX_TERMINALS, opts);
  return term ? { cmd: term, args: [], cwd: folder } : null;
}

// Our own Electron variables would make VS Code (also Electron) start as plain Node.
function cleanEnv(env) {
  return Object.fromEntries(Object.entries(env).filter(([k]) => !k.startsWith('ELECTRON_')));
}

function launch({ cmd, args, cwd }, { spawn, env }) {
  return new Promise((resolve) => {
    let child;
    try {
      // detached: the program outlives where-was-i, and on Windows a console gets its own window.
      child = spawn(cmd, args, { cwd, env: cleanEnv(env), detached: true, stdio: 'ignore', windowsHide: false });
    } catch (err) {
      resolve(err);
      return;
    }
    child.once('error', resolve);
    child.once('spawn', () => {
      child.unref();
      resolve(null);
    });
  });
}

function isFolder(p) {
  try {
    return path.isAbsolute(p) && fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

// The full path of a file in a project, or a refusal. Links are followed first: one that leads out of
// the project could point at anything.
async function fileInside(root, relPath) {
  const full = path.resolve(root, relPath);
  try {
    const [realRoot, real] = await Promise.all([fs.promises.realpath(root), fs.promises.realpath(full)]);
    const rel = path.relative(realRoot, real);
    if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return { message: 'That file leads outside the project, so it was not opened.' };
    if (!(await fs.promises.stat(real)).isFile()) return { message: 'That is not a file.' };
    return { full };
  } catch (err) {
    return { message: err.code === 'ENOENT' || err.code === 'ENOTDIR' ? 'That file is not there any more.' : `Could not open the file: ${err.message}` };
  }
}

// VS Code splits what follows -g at every colon, so a file named a:12 would open as line 12 of a.
// Such a file (Windows has none) opens without its line. The path is absolute, so it can never be
// taken for a flag.
function fileArgs(full, line, platform) {
  const plain = !Number.isInteger(line) || line < 1 || (platform !== 'win32' && full.includes(':'));
  return plain ? [full] : ['-g', `${full}:${line}`];
}

const GONE = { ok: false, message: 'That folder is not there any more.' };

// openPath(folder) -> Promise<string>, '' on success, and showItem(path): Electron's
// shell.openPath and shell.showItemInFolder.
function createOpeners({
  openPath, showItem, platform = process.platform, env = process.env, exists = fs.existsSync, spawn = childProcess.spawn, folderExists = isFolder,
}) {
  const deps = { env, platform, exists };

  // openPath runs a file it is given, so what is there is checked again at the time of the click.
  async function openFolder(folder) {
    if (!folderExists(folder)) return GONE;
    // macOS starts a folder named like an app as a program. That one is only pointed at.
    if (platform === 'darwin' && path.posix.extname(folder)) {
      showItem(folder);
      return { ok: true, message: 'Shown in its folder.' };
    }
    const problem = await openPath(folder);
    return problem ? { ok: false, message: `Could not open the folder: ${problem}` } : { ok: true, message: 'Opened the folder.' };
  }

  async function startEditor(args) {
    const command = editorCommand(args, deps);
    return Boolean(command) && !(await launch(command, { spawn, env }));
  }

  return {
    openFolder,
    async openEditor(folder) {
      if (!folderExists(folder)) return GONE;
      if (await startEditor([folder])) return { ok: true, message: 'Opened in VS Code.' };
      const result = await openFolder(folder);
      return result.ok ? { ok: true, message: 'VS Code was not found, so the folder was opened.' } : result;
    },
    // Shown, never run: without an editor the file manager points at it. openPath would hand it to
    // the system's default program, and for a .bat that means running it.
    async openFile(root, relPath, line) {
      if (!folderExists(root)) return GONE;
      const { full, message } = await fileInside(root, String(relPath));
      if (!full) return { ok: false, message };
      if (await startEditor(fileArgs(full, line, platform))) return { ok: true, message: 'Opened in VS Code.' };
      showItem(full);
      return { ok: true, message: 'VS Code was not found, so the file is shown in its folder.' };
    },
    async openTerminal(folder) {
      if (!folderExists(folder)) return GONE;
      const command = terminalCommand(folder, deps);
      if (!command) return { ok: false, message: 'No terminal was found.' };
      const err = await launch(command, { spawn, env });
      return err ? { ok: false, message: `Could not open a terminal: ${err.message}` } : { ok: true, message: 'Opened a terminal.' };
    },
  };
}

module.exports = { createOpeners, editorCommand, terminalCommand, findOnPath, fileArgs };
