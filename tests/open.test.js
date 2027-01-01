const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { createOpeners, editorCommand, terminalCommand, findOnPath, fileArgs } = require('../src/main/open');

const has = (...files) => (p) => files.includes(p);
const win = (files, env = {}) => ({
  platform: 'win32', env: { PATH: 'C:\\bin;C:\\VS Code\\bin', ...env }, exists: has(...files), folderExists: () => true,
});
const VS_CODE = ['C:\\VS Code\\bin\\code.cmd', 'C:\\VS Code\\Code.exe'];

function fakeSpawn(calls, { fail = false } = {}) {
  return (cmd, args, options) => {
    calls.push({ cmd, args, options });
    const child = new EventEmitter();
    child.unref = () => {};
    setImmediate(() => (fail ? child.emit('error', new Error('ENOENT')) : child.emit('spawn')));
    return child;
  };
}

test('finds Code.exe next to code.cmd on Windows', () => {
  assert.deepEqual(editorCommand(['C:\\code\\shop'], win(VS_CODE)), { cmd: 'C:\\VS Code\\Code.exe', args: ['C:\\code\\shop'] });
});

test('finds VS Code in its usual place when it is not on PATH', () => {
  const exe = 'C:\\Users\\me\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe';
  assert.equal(editorCommand(['C:\\x'], win([exe], { LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' })).cmd, exe);
  assert.equal(editorCommand(['C:\\x'], win([])), null);
});

test('uses code on PATH on macOS and Linux, else the one inside the Mac app', () => {
  const env = { PATH: '/usr/bin:/usr/local/bin' };
  assert.deepEqual(editorCommand(['/c/x'], { platform: 'linux', env, exists: has('/usr/local/bin/code') }), { cmd: '/usr/local/bin/code', args: ['/c/x'] });
  const inApp = '/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code';
  assert.deepEqual(editorCommand(['/c/x'], { platform: 'darwin', env, exists: has(inApp) }), { cmd: inApp, args: ['/c/x'] });
  assert.equal(editorCommand(['/c/x'], { platform: 'linux', env, exists: has(inApp) }), null);
});

test('never looks for programs in a relative PATH entry', () => {
  assert.equal(findOnPath(['code'], { env: { PATH: '.::bin' }, platform: 'linux', exists: () => true }), null);
  assert.equal(findOnPath(['wt.exe'], { env: { PATH: '.;bin' }, platform: 'win32', exists: () => true }), null);
});

test('opens Windows Terminal in the folder, else cmd by its full path', () => {
  assert.deepEqual(terminalCommand('C:\\code\\shop', win(['C:\\bin\\wt.exe'])), { cmd: 'C:\\bin\\wt.exe', args: ['-d', 'C:\\code\\shop'] });
  assert.deepEqual(terminalCommand('C:\\code\\shop', win([])), { cmd: 'C:\\Windows\\System32\\cmd.exe', args: ['/K'], cwd: 'C:\\code\\shop' });
});

test('a folder with a ; in its name never reaches wt, which would run what follows', () => {
  const deps = win(['C:\\bin\\wt.exe'], { ComSpec: 'C:\\Windows\\system32\\cmd.exe' });
  assert.deepEqual(terminalCommand('C:\\code\\x;calc', deps), { cmd: 'C:\\Windows\\system32\\cmd.exe', args: ['/K'], cwd: 'C:\\code\\x;calc' });
});

test('opens Terminal.app on macOS and the first terminal found on Linux', () => {
  assert.deepEqual(terminalCommand('/c/x', { platform: 'darwin', env: {}, exists: has() }), { cmd: 'open', args: ['-a', 'Terminal', '/c/x'] });
  const env = { PATH: '/usr/bin' };
  assert.deepEqual(terminalCommand('/c/x', { platform: 'linux', env, exists: has('/usr/bin/konsole', '/usr/bin/xterm') }), { cmd: '/usr/bin/konsole', args: [], cwd: '/c/x' });
  assert.equal(terminalCommand('/c/x', { platform: 'linux', env, exists: has() }), null);
});

test('spawns the editor detached, without a shell or our Electron variables', async () => {
  const calls = [];
  const openers = createOpeners({ ...win(VS_CODE, { ELECTRON_RUN_AS_NODE: '1' }), spawn: fakeSpawn(calls) });
  assert.equal((await openers.openEditor('C:\\code\\shop')).ok, true);
  assert.equal(calls[0].options.detached, true);
  assert.equal(calls[0].options.shell, undefined);
  assert.equal(calls[0].options.env.ELECTRON_RUN_AS_NODE, undefined);
});

test('falls back to the folder when there is no editor or it fails to start', async () => {
  const opened = [];
  const openPath = async (p) => { opened.push(p); return ''; };
  await createOpeners({ ...win([]), spawn: fakeSpawn([]), openPath }).openEditor('C:\\a');
  await createOpeners({ ...win(VS_CODE), spawn: fakeSpawn([], { fail: true }), openPath }).openEditor('C:\\b');
  assert.deepEqual(opened, ['C:\\a', 'C:\\b']);
});

test('says why a folder did not open', async () => {
  const openers = createOpeners({ ...win([]), openPath: async () => 'Access denied' });
  assert.deepEqual(await openers.openFolder('C:\\a'), { ok: false, message: 'Could not open the folder: Access denied' });
});

test('a project named like a Mac app is shown, not started', async () => {
  const shown = [];
  const openers = createOpeners({
    platform: 'darwin', env: {}, exists: has(), folderExists: () => true,
    showItem: (p) => shown.push(p), openPath: () => assert.fail('would start it'),
  });
  assert.equal((await openers.openFolder('/code/Evil.app')).ok, true);
  assert.deepEqual(shown, ['/code/Evil.app']);
});

test('never hands openPath something that is no longer a folder', async () => {
  const opened = [];
  const calls = [];
  const openers = createOpeners({
    ...win(['C:\\bin\\wt.exe']), folderExists: () => false, spawn: fakeSpawn(calls), openPath: async (p) => { opened.push(p); return ''; },
  });
  for (const open of ['openFolder', 'openEditor', 'openTerminal']) {
    assert.equal((await openers[open]('C:\\code\\gone')).ok, false, open);
  }
  assert.deepEqual([opened, calls], [[], []]);
});

// A project with one file, a file next to it, and openers that record what they were asked to do.
function project(t, { files = VS_CODE, fail = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'where-was-i-open-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const root = path.join(dir, 'shop');
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src', 'cart.js'), '');
  fs.writeFileSync(path.join(dir, 'secret.txt'), '');
  const calls = [];
  const shown = [];
  const openers = createOpeners({
    ...win(files), spawn: fakeSpawn(calls, { fail }), showItem: (p) => shown.push(p), openPath: () => assert.fail('a file must never be run'),
  });
  return { dir, root, calls, shown, openers };
}

test('opens a file at its line', async (t) => {
  const { root, calls, openers } = project(t);
  const full = path.join(root, 'src', 'cart.js');
  assert.equal((await openers.openFile(root, 'src/cart.js', 88)).ok, true);
  assert.equal((await openers.openFile(root, 'src/cart.js')).ok, true);
  assert.deepEqual(calls.map((c) => c.args), [['-g', `${full}:88`], [full]]);
});

test('shows the file in its folder when there is no editor, and never runs it', async (t) => {
  for (const options of [{ files: [] }, { fail: true }]) {
    const { root, shown, openers } = project(t, options);
    assert.equal((await openers.openFile(root, 'src/cart.js', 88)).ok, true);
    assert.deepEqual(shown, [path.join(root, 'src', 'cart.js')]);
  }
});

test('opens nothing outside the project, nor folders or files that are gone', async (t) => {
  const { dir, root, calls, shown, openers } = project(t);
  for (const bad of ['../secret.txt', path.join(dir, 'secret.txt'), 'src', '', 'src/gone.js', 'src/cart.js/x']) {
    assert.equal((await openers.openFile(root, bad, 1)).ok, false, bad);
  }
  assert.deepEqual([calls, shown], [[], []]);
});

test('does not follow a link out of the project', async (t) => {
  const { dir, root, calls, shown, openers } = project(t);
  // A junction needs no rights on Windows, and is a plain link elsewhere.
  fs.symlinkSync(dir, path.join(root, 'out'), 'junction');
  const result = await openers.openFile(root, 'out/secret.txt', 1);
  assert.equal(result.ok, false);
  assert.match(result.message, /outside the project/);
  assert.deepEqual([calls, shown], [[], []]);
});

test('a project reached through a link still opens its own files', async (t) => {
  const { dir, root, calls, openers } = project(t);
  const link = path.join(dir, 'link');
  fs.symlinkSync(root, link, 'junction');
  assert.equal((await openers.openFile(link, 'src/cart.js', 2)).ok, true);
  assert.equal(calls.length, 1);
});

test('a name with a colon or a dash cannot change what VS Code does', () => {
  assert.deepEqual(fileArgs('/c/a:12', 5, 'linux'), ['/c/a:12']);
  assert.deepEqual(fileArgs('/c/--wait', 5, 'linux'), ['-g', '/c/--wait:5']);
  assert.deepEqual(fileArgs('C:\\c\\a.js', 5, 'win32'), ['-g', 'C:\\c\\a.js:5']);
});
