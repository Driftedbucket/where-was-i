const test = require('node:test');
const assert = require('node:assert');
const { createDemoParts } = require('../src/main/demo-mode');
const { createSession } = require('../src/main/session');

function fakeWorld() {
  const book = (name) => ({
    id: `id-${name}`, root: `/home/you/${name}`, name, lastOpened: 1, lastTouched: 1, branch: 'main', openChanges: 9, todos: 9, missing: false,
  });
  const books = [book('shop'), book('blog')];
  return {
    shelf: () => books.map((b) => ({ ...b })),
    read: async (id) => {
      const { root, name } = books.find((b) => b.id === id);
      return {
        id, root, name, branch: 'feat', lastTouched: 2, summary: 'You were here.',
        changes: { total: 1, files: [{ id: 'c1', path: 'a.js' }] }, todos: { total: 1, items: [{ id: 't1', file: 'a.js', line: 1 }] },
      };
    },
  };
}

const demoSession = () => createSession({
  ...createDemoParts(fakeWorld()), now: () => 50, platform: 'linux', home: '/home/you', pickFolder: () => assert.fail('no picker in the demo'),
});

test('opens a pretend project and moves it to the front', async () => {
  const session = demoSession();
  assert.equal(session.state().demo, true);
  assert.equal((await session.openBook('id-blog')).ok, true);
  const { current, shelf } = session.state();
  assert.equal(current.name, 'blog');
  assert.deepEqual(shelf.map((b) => b.name), ['blog', 'shop']);
  assert.deepEqual([shelf[0].branch, shelf[0].openChanges, shelf[0].lastOpened], ['feat', 1, 50]);
  assert.equal((await session.refresh()).ok, true);
});

test('opens nothing real', async () => {
  const session = demoSession();
  await session.openBook('id-shop');
  for (const [name, id] of [['openChange', 'c1'], ['openTodo', 't1'], ['openFolder'], ['openEditor'], ['openTerminal']]) {
    assert.deepEqual(await session[name](id), { ok: true, message: 'Demo mode: nothing was opened.' }, name);
  }
  assert.equal((await session.openPath('/home/me/real')).ok, false);
  assert.equal((await session.chooseProject()).ok, false);
  assert.equal(session.state().current.name, 'shop');
});

test('forgets a book until the next start', () => {
  const session = demoSession();
  assert.equal(session.forgetBook('id-shop').ok, true);
  assert.deepEqual(session.state().shelf.map((b) => b.name), ['blog']);
  assert.equal(demoSession().state().shelf.length, 2);
});
