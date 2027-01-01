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
  assert.deepEqual(states[0].loading, { name: 'a' });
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
  assert.deepEqual([session.state().loading, session.state().error], [{ name: 'b' }, null]);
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
