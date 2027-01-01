const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');
const path = require('path');
const { pathToFileURL } = require('url');
const { registerIpc } = require('../src/main/ipc');

const PAGE = path.resolve('some folder #1', 'index.html');

// The real preload script on a pretend Electron, wired to the real routes. Returns what the page
// would see, and the calls that reach the session.
function wire({ url = pathToFileURL(PAGE).href } = {}) {
  const calls = [];
  const session = new Proxy({}, { get: (_t, name) => (...args) => { calls.push([name, ...args]); return { ok: true, message: name }; } });
  const frame = { url };
  const contents = { mainFrame: frame };
  const event = { sender: contents, senderFrame: frame };
  const handlers = {};
  registerIpc({ handle: (channel, fn) => { handlers[channel] = fn; }, session, contents: () => contents, page: PAGE });

  const listeners = new Set();
  let api = null;
  const electron = {
    contextBridge: { exposeInMainWorld: (name, value) => { assert.equal(name, 'whereWasI'); api = value; } },
    ipcRenderer: {
      invoke: async (channel, ...args) => handlers[channel](event, ...args),
      on: (_channel, fn) => listeners.add(fn),
      removeListener: (_channel, fn) => listeners.delete(fn),
    },
    webUtils: { getPathForFile: (file) => { if (!file.real) throw new TypeError('not a File'); return file.real; } },
  };
  const load = Module._load;
  const script = require.resolve('../src/main/preload');
  delete require.cache[script];
  Module._load = (request, ...rest) => (request === 'electron' ? electron : load(request, ...rest));
  try {
    require(script);
  } finally {
    Module._load = load;
  }
  return { api, calls, handlers, event, listeners };
}

test('the window gets exactly the calls of the contract, and each has an answer', async () => {
  const { api, calls, handlers } = wire();
  const { onState, openDropped, getState, ...rest } = api;
  assert.deepEqual(Object.keys(rest).sort(), [
    'chooseProject', 'closeProject', 'copySummary', 'forgetBook', 'openBook', 'openChange', 'openEditor', 'openFolder',
    'openTerminal', 'openTodo', 'refresh',
  ]);
  for (const name of Object.keys(rest)) assert.equal((await rest[name]('x1')).message, name);
  await getState();
  await openDropped({ real: '/code/shop' });
  assert.deepEqual(calls.at(-1), ['openPath', '/code/shop']);
  assert.equal(Object.keys(handlers).length, calls.length);
});

test('only strings cross, and a made-up file has no path', async () => {
  const { api, calls } = wire();
  await api.openChange({ path: '/etc' });
  await api.openBook();
  await api.openDropped({ path: '/etc' });
  assert.deepEqual(calls, [['openChange', '[object Object]'], ['openBook', 'undefined'], ['openPath', '']]);
});

test('state arrives until unsubscribed', () => {
  const { api, listeners } = wire();
  const seen = [];
  const stop = api.onState((state) => seen.push(state));
  listeners.forEach((fn) => fn({}, 'one'));
  stop();
  listeners.forEach((fn) => fn({}, 'two'));
  assert.deepEqual(seen, ['one']);
});

test('answers no other page, frame or window', () => {
  const { handlers, event, calls } = wire();
  const ask = (e) => () => handlers['state:get'](e);
  assert.throws(ask({ ...event, sender: {} }), /only its own window/);
  assert.throws(ask({ ...event, senderFrame: { url: event.senderFrame.url } }), /only its own window/);
  assert.throws(ask({ ...event, senderFrame: null }), /only its own window/);
  for (const url of ['https://example.com/index.html', pathToFileURL(path.resolve('other.html')).href, 'about:blank', '']) {
    const other = wire({ url });
    assert.throws(() => other.handlers['state:get'](other.event), /only its own window/, url);
  }
  assert.deepEqual(calls, []);
  assert.doesNotThrow(ask(event));
});
