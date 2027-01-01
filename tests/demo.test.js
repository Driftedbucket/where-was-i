const test = require('node:test');
const assert = require('node:assert');
const { createDemoWorld } = require('../src/core/demo');

const NOW = 1_800_000_000_000;
const world = createDemoWorld({ now: NOW });
const readAll = () => Promise.all(world.shelf().filter((b) => !b.missing).map((b) => world.read(b.id)));

const BOOK = ['id', 'root', 'name', 'lastOpened', 'lastTouched', 'branch', 'openChanges', 'todos', 'missing'];
const BRIEFING = ['id', 'root', 'name', 'remote', 'branch', 'detached', 'upstream', 'upstreamState', 'ahead', 'behind', 'identity', 'stashes', 'operation',
  'commits', 'changes', 'todos', 'lastTouched', 'summary', 'warnings', 'readAt'];
const sorted = (list) => [...list].sort();

test('the demo shelf follows the contract, last opened first', () => {
  const shelf = world.shelf();
  assert.ok(shelf.length >= 8 && shelf.length <= 24);
  assert.equal(new Set(shelf.map((b) => b.id)).size, shelf.length);
  for (const b of shelf) {
    assert.deepEqual(sorted(Object.keys(b)), sorted(BOOK), b.name);
    assert.match(b.id, /^[0-9a-f]{12}$/);
  }
  assert.deepEqual(shelf.map((b) => b.lastOpened), shelf.map((b) => b.lastOpened).sort((a, b) => b - a));
  assert.equal(shelf.filter((b) => b.missing).length, 1);
});

test('the shelf is a copy, and the same every time', () => {
  world.shelf()[0].name = 'changed';
  assert.deepEqual(world.shelf(), createDemoWorld({ now: NOW }).shelf());
});

test('demo briefings follow the contract and agree with the shelf', async () => {
  for (const b of await readAll()) {
    assert.deepEqual(sorted(Object.keys(b)), sorted(BRIEFING), b.name);
    const book = world.shelf().find((x) => x.id === b.id);
    assert.equal(book.openChanges, b.changes.total);
    assert.equal(book.todos, b.todos.total);
    assert.equal(book.lastTouched, b.lastTouched);

    assert.equal(b.upstreamState === null, b.upstream === null);
    assert.equal(b.ahead === null, b.upstream === null);
    for (const list of [b.changes.files, b.todos.items]) assert.equal(new Set(list.map((x) => x.id)).size, list.length, b.name);

    const { changes: c, todos: t } = b;
    assert.ok(c.files.length <= 200 && t.items.length <= 200 && b.commits.length <= 20);
    assert.ok(c.total >= c.files.length && t.total >= t.items.length);
    assert.ok(c.unstaged >= 0);
    for (const f of c.files) {
      assert.match(f.status, /^[MADRU?]$/);
      assert.equal(f.modified === null, f.status === 'D');
      assert.match(f.id, /^c[0-9a-f]{8}$/);
      if ('?U'.includes(f.status)) assert.deepEqual([f.added, f.removed], [null, null]);
      assert.ok(f.staged || !f.partly);
    }
    assert.deepEqual(c.files.map((f) => f.modified || 0).filter(Boolean), c.files.map((f) => f.modified || 0).filter(Boolean).sort((x, y) => y - x), b.name);
    assert.deepEqual(b.commits.map((x) => x.date), b.commits.map((x) => x.date).sort((x, y) => y - x), b.name);
    for (const i of t.items) {
      assert.ok(['TODO', 'FIXME', 'HACK', 'XXX', 'BUG', 'TASK'].includes(i.tag));
      assert.ok(i.text.length <= 200);
      assert.equal(i.changed, c.files.some((f) => f.path === i.file));
    }
    const firstElsewhere = t.items.findIndex((i) => !i.changed);
    if (firstElsewhere >= 0) assert.ok(t.items.slice(firstElsewhere).every((i) => !i.changed), b.name);
  }
});

test('the demo shows every state the window has', async () => {
  const all = await readAll();
  const has = (name, check) => assert.ok(all.some(check), name);
  has('merge with conflicts', (b) => b.operation === 'merge' && b.changes.conflicted);
  has('detached', (b) => b.detached && b.branch === null);
  has('no commits', (b) => !b.commits.length);
  has('all clean', (b) => b.commits.length && !b.changes.total && !b.todos.total && !b.warnings.length);
  has('long list', (b) => b.changes.files.length === 200);
  has('capped', (b) => b.todos.capped);
  has('warning', (b) => b.warnings.length);
  has('commits by others', (b) => b.commits.some((c) => !c.mine));
  has('stash', (b) => b.stashes);
});

test('summaries are the real ones', async () => {
  const { summarise } = require('../src/core/summary');
  for (const b of await readAll()) assert.equal(b.summary, summarise(b, { now: NOW }), b.name);
});

test('a project that was moved cannot be read', async () => {
  const gone = world.shelf().find((b) => b.missing);
  await assert.rejects(world.read(gone.id), /not there any more/);
});
