const test = require('node:test');
const assert = require('node:assert');
const { createSession, sentence } = require('../src/main/session');

const ROOTS = { a: '/code/a', b: '/code/b' };

function briefing(root, extra = {}) {
  const name = root.split('/').pop();
  return {
    id: `id-${name}`, root, name, summary: `You were in ${name}.`,
    changes: { total: 1, files: [{ id: 'c1', path: 'src/cart.js' }] },
    todos: { total: 1, items: [{ id: 't1', file: 'src/tax.js', line: 88 }] },
    ...extra,
  };
}

function fakeShelf() {
  let books = [];
  return {
    checks: 0,
    list: () => books.map((b) => ({ ...b })),
    find: (id) => books.find((b) => b.id === id) || null,
    add({ id, root, name }) { books = [{ id, root, name }, ...books.filter((b) => b.id !== id)]; },
    update(next) { books = books.map((b) => (b.id === next.id ? { ...b, updated: true } : b)); },
    forget(id) {
      const had = books.some((b) => b.id === id);
      books = books.filter((b) => b.id !== id);
      return had;
    },
    async check() { this.checks += 1; },
  };
}

// A session whose reads finish when the test says so: reads[n].resolve(...) or .reject(...).
function setup(extra = {}) {
  const reads = [];
  const states = [];
  const recents = fakeShelf();
  const session = createSession({
    locate: async (folder) => folder,
    readBriefing: (root, { signal }) => new Promise((resolve, reject) => reads.push({ root, signal, resolve, reject })),
    recents,
    now: () => 1000,
    onUpdate: (state) => states.push(state),
    platform: 'linux',
    home: '/home/me',
    ...extra,
  });
  return { session, reads, states, recents };
}

const settled = () => new Promise((resolve) => setImmediate(resolve));

async function opened(extra) {
  const all = setup(extra);
  const opening = all.session.openPath(ROOTS.a);
  await settled();
  all.reads[0].resolve(briefing(ROOTS.a));
  assert.deepEqual(await opening, { ok: true, message: '' });
  return all;
}

test('opens a project and puts it on the shelf', async () => {
  const { session, states } = await opened();
  assert.deepEqual(states[0].loading, { name: 'a', again: false });
  assert.equal(states[0].current, null);
  const { shelf, current, loading, error, demo, platform, home } = session.state();
  assert.deepEqual([shelf.map((b) => b.id), current.name, loading, error], [['id-a'], 'a', null, null]);
  assert.deepEqual([demo, platform, home], [false, 'linux', '/home/me']);
  assert.deepEqual(states.at(-1), session.state());
});

test('a slow read never replaces a project opened after it', async () => {
  const { session, reads, recents } = setup();
  const first = session.openPath(ROOTS.a);
  await settled();
  const second = session.openPath(ROOTS.b);
  await settled();
  assert.equal(reads[0].signal.aborted, true);
  reads[1].resolve(briefing(ROOTS.b));
  assert.equal((await second).ok, true);
  reads[0].resolve(briefing(ROOTS.a));
  assert.deepEqual(await first, { ok: false, message: '' });
  assert.equal(session.state().current.name, 'b');
  assert.deepEqual(recents.list().map((b) => b.name), ['b']);
});

test('an overtaken read that fails says nothing and keeps the newer one loading', async () => {
  const { session, reads } = setup();
  const first = session.openPath(ROOTS.a);
  await settled();
  session.openPath(ROOTS.b);
  reads[0].reject(new Error('aborted'));
  assert.deepEqual(await first, { ok: false, message: '' });
  assert.deepEqual([session.state().loading, session.state().error], [{ name: 'b', again: false }, null]);
});

test('a folder that cannot be opened leaves the open project as it was', async () => {
  const { session } = await opened({
    locate: async (folder) => {
      if (folder === ROOTS.b) throw new Error('b is not a git project yet.');
      return folder;
    },
  });
  assert.deepEqual(await session.openPath(ROOTS.b), { ok: false, message: 'b is not a git project yet.' });
  const { current, error, loading, shelf } = session.state();
  assert.deepEqual([current.name, error, loading, shelf.length], ['a', 'b is not a git project yet.', null, 1]);
});

test('errors are sentences', () => {
  assert.equal(sentence(new Error('shop is not a git project yet.'), 'shop'), 'shop is not a git project yet.');
  assert.equal(sentence(new Error('git was not found\n  at x'), 'shop'), 'git was not found.');
  assert.equal(sentence(Object.assign(new Error('EACCES: denied'), { code: 'EACCES' }), 'shop'), 'shop could not be read: EACCES: denied.');
  assert.equal(sentence(undefined, 'shop'), 'shop could not be read.');
});

test('refuses what is not an absolute path', async () => {
  const { session, reads } = setup();
  for (const bad of ['', 'code/a', undefined, { path: '/x' }]) assert.equal((await session.openPath(bad)).ok, false);
  assert.equal(reads.length, 0);
});

test('a cancelled picker changes nothing', async () => {
  const picks = [null, ROOTS.a];
  const { session, reads, states } = setup({ pickFolder: async () => picks.shift() });
  assert.deepEqual(await session.chooseProject(), { ok: false, message: '' });
  assert.equal(states.length, 0);
  const opening = session.chooseProject();
  await settled();
  reads[0].resolve(briefing(ROOTS.a));
  assert.equal((await opening).ok, true);
});

test('opens books by id, and only those on the shelf', async () => {
  const { session, reads } = await opened();
  session.closeProject();
  const opening = session.openBook('id-a');
  await settled();
  assert.equal(reads[1].root, ROOTS.a);
  reads[1].resolve(briefing(ROOTS.a));
  assert.equal((await opening).ok, true);
  assert.equal((await session.openBook('/etc')).ok, false);
});

test('closing goes back to the shelf and stops a read under way', async () => {
  const { session, reads } = await opened();
  const opening = session.openPath(ROOTS.b);
  await settled();
  assert.equal(session.closeProject().ok, true);
  reads[1].resolve(briefing(ROOTS.b));
  assert.equal((await opening).ok, false);
  const { current, loading, shelf } = session.state();
  assert.deepEqual([current, loading, shelf.length], [null, null, 1]);
});

test('a forgotten book stays off the shelf, even one still being opened', async () => {
  const { session, reads } = await opened();
  session.closeProject();
  const opening = session.openBook('id-a');
  await settled();
  assert.equal(session.forgetBook('id-a').ok, true);
  reads[1].resolve(briefing(ROOTS.a));
  assert.equal((await opening).ok, false);
  assert.deepEqual(session.state().shelf, []);
  assert.equal(session.forgetBook('id-a').ok, false);
});

test('a refresh keeps the old briefing shown while reading', async () => {
  const { session, reads, recents } = await opened();
  const reading = session.refresh();
  assert.deepEqual([session.state().current.summary, session.state().loading], ['You were in a.', { name: 'a', again: true }]);
  reads[1].resolve(briefing(ROOTS.a, { summary: 'You did more.' }));
  assert.equal((await reading).ok, true);
  assert.equal(session.state().current.summary, 'You did more.');
  assert.equal(recents.list()[0].updated, true);
});

test('a refresh that fails keeps the old briefing and says why', async () => {
  const { session, reads } = await opened();
  const reading = session.refresh();
  reads[1].reject(new Error('That folder is not there any more.'));
  assert.equal((await reading).ok, false);
  assert.deepEqual([session.state().current.name, session.state().error], ['a', 'That folder is not there any more.']);
});

test('a refresh needs an open project', async () => {
  assert.deepEqual(await setup().session.refresh(), { ok: false, message: 'No project is open.' });
});

test('waking reads again quietly, but not when that just happened', async () => {
  let clock = 1000;
  const { session, reads, states } = await opened({ now: () => clock });
  await session.wake();
  assert.equal(reads.length, 1, 'just read');
  clock += 6000;
  const before = states.length;
  const waking = session.wake();
  session.wake();
  assert.equal(reads.length, 2, 'one read at a time');
  assert.equal(states.length, before, 'no loading shown');
  reads[1].resolve(briefing(ROOTS.a, { summary: 'You did more.' }));
  await waking;
  assert.equal(session.state().current.summary, 'You did more.');
});

test('a quiet read clears only an error of its own', async () => {
  let clock = 1000;
  const { session, reads } = await opened({
    now: () => clock,
    locate: async (folder) => {
      if (folder === ROOTS.b) throw new Error('b is not a git project yet.');
      return folder;
    },
  });
  const wake = async (finish) => {
    clock += 6000;
    const waking = session.wake();
    finish(reads.at(-1));
    await waking;
    return session.state().error;
  };
  await session.openPath(ROOTS.b);
  assert.equal(await wake((r) => r.resolve(briefing(ROOTS.a))), 'b is not a git project yet.');
  assert.equal(await wake((r) => r.reject(new Error('git is missing.'))), 'git is missing.');
  assert.equal(await wake((r) => r.resolve(briefing(ROOTS.a))), null);
});

test('waking on the shelf looks which projects are still there', async () => {
  const { session, recents } = setup();
  await session.wake();
  assert.equal(recents.checks, 1);
});

function recordingOpeners(calls) {
  const record = (name) => async (...args) => { calls.push([name, ...args]); return { ok: true, message: name }; };
  return Object.fromEntries(['openFile', 'openFolder', 'openEditor', 'openTerminal'].map((name) => [name, record(name)]));
}

test('looks up changes and TODOs by id', async () => {
  const calls = [];
  const { session } = await opened({ openers: recordingOpeners(calls) });
  assert.equal((await session.openChange('c1')).ok, true);
  assert.equal((await session.openTodo('t1')).ok, true);
  assert.deepEqual(calls, [['openFile', ROOTS.a, 'src/cart.js', undefined], ['openFile', ROOTS.a, 'src/tax.js', 88]]);
  for (const bad of ['../../etc/passwd', 't1', '']) assert.equal((await session.openChange(bad)).ok, false);
  assert.equal((await session.openTodo('c1')).message, 'That TODO is no longer in the list.');
  assert.equal(calls.length, 2);
});

test('opens the project itself and copies its summary', async () => {
  const calls = [];
  const { session } = await opened({ openers: recordingOpeners(calls), copy: (text) => calls.push(['copy', text]) });
  for (const name of ['openFolder', 'openEditor', 'openTerminal', 'copySummary']) assert.equal((await session[name]()).ok, true);
  assert.deepEqual(calls, [['openFolder', ROOTS.a], ['openEditor', ROOTS.a], ['openTerminal', ROOTS.a], ['copy', 'You were in a.']]);
});

test('with no project open there is nothing to open or copy', async () => {
  const { session } = setup();
  for (const name of ['openFolder', 'openEditor', 'openTerminal', 'copySummary', 'openChange', 'openTodo']) {
    assert.deepEqual(await session[name]('c1'), { ok: false, message: 'No project is open.' }, name);
  }
});
