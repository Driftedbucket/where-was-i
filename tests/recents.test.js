const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createRecents, bookId, MAX_BOOKS } = require('../src/core/recents');

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'where-was-i-shelf-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const briefing = (root, extra = {}) => ({
  root, name: path.basename(root), branch: 'main', lastTouched: 5, changes: { total: 4 }, todos: { total: 31 }, ...extra,
});
const names = (shelf) => shelf.list().map((b) => b.name);

function quietly(t) {
  t.mock.method(console, 'error', () => {});
}

test('starts empty and remembers what was opened', (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, 'nested', 'shelf.json');
  const root = path.join(dir, 'shop');
  const shelf = createRecents({ file });
  assert.deepEqual(shelf.list(), []);
  shelf.add(briefing(root), 1000);
  const book = {
    id: bookId(root), root, name: 'shop', lastOpened: 1000, lastTouched: 5, branch: 'main', openChanges: 4, todos: 31, missing: false,
  };
  assert.deepEqual(shelf.list(), [book]);
  assert.deepEqual(createRecents({ file }).list(), [book]);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['shelf.json'], 'no temp file left');
});

test('the last opened comes first, once', (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, 'shelf.json');
  const shelf = createRecents({ file });
  shelf.add(briefing(path.join(dir, 'a')), 1);
  shelf.add(briefing(path.join(dir, 'b')), 2);
  shelf.add(briefing(path.join(dir, 'a')), 3);
  assert.deepEqual(names(shelf), ['a', 'b']);
  assert.deepEqual(names(createRecents({ file })), ['a', 'b']);
});

test('holds at most 24 books', (t) => {
  const dir = tempDir(t);
  const shelf = createRecents({ file: path.join(dir, 'shelf.json') });
  for (let i = 0; i < MAX_BOOKS + 3; i++) shelf.add(briefing(path.join(dir, `p${i}`)), i + 1);
  assert.equal(shelf.list().length, 24);
  assert.equal(names(shelf)[0], 'p26');
  assert.equal(names(shelf).at(-1), 'p3');
});

test('paths differ by case on Linux but not on Windows', (t) => {
  const dir = tempDir(t);
  const win = createRecents({ file: path.join(dir, 'win.json'), platform: 'win32' });
  win.add(briefing('C:\\Code\\Shop', { name: 'Shop' }), 1);
  win.add(briefing('c:\\code\\shop', { name: 'shop' }), 2);
  assert.deepEqual(names(win), ['shop']);
  const linux = createRecents({ file: path.join(dir, 'linux.json'), platform: 'linux' });
  linux.add(briefing('/code/Shop', { name: 'Shop' }), 1);
  linux.add(briefing('/code/shop', { name: 'shop' }), 2);
  assert.deepEqual(names(linux), ['shop', 'Shop']);
});

test('a read keeps the place on the shelf, and does not bring back a forgotten book', (t) => {
  const dir = tempDir(t);
  const shelf = createRecents({ file: path.join(dir, 'shelf.json') });
  const a = path.join(dir, 'a');
  shelf.add(briefing(a), 1);
  shelf.add(briefing(path.join(dir, 'b')), 2);
  shelf.update(briefing(a, { branch: 'fix', changes: { total: 0 } }));
  assert.deepEqual(names(shelf), ['b', 'a']);
  const book = shelf.find(bookId(a));
  assert.deepEqual([book.branch, book.openChanges, book.lastOpened], ['fix', 0, 1]);
  assert.equal(shelf.forget(bookId(a)), true);
  assert.equal(shelf.forget(bookId(a)), false);
  shelf.update(briefing(a));
  assert.deepEqual(names(shelf), ['b']);
  assert.equal(shelf.find(bookId(a)), null);
});

test('a part that could not be read keeps what the book said before', (t) => {
  const dir = tempDir(t);
  const root = path.join(dir, 'shop');
  const shelf = createRecents({ file: path.join(dir, 'shelf.json') });
  shelf.add(briefing(root, { branch: 'feat', changes: { total: 4 }, todos: { total: 9 } }), 1);
  shelf.update(briefing(root, { branch: null, changes: { total: 0 }, todos: { total: 0 }, warnings: ['Open changes could not be read: x', 'TODOs could not be read: x'] }));
  const { branch, openChanges, todos } = shelf.find(bookId(root));
  assert.deepEqual([branch, openChanges, todos], ['feat', 4, 9]);
});

test('drops bad values one by one', (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, 'shelf.json');
  const root = path.join(dir, 'shop');
  fs.writeFileSync(file, JSON.stringify({
    books: [
      null, 'x', {}, { root: 'relative/path' },
      { root, id: 'not-its-id', name: 7, lastOpened: 'soon', lastTouched: -1, branch: {}, openChanges: 1.5, todos: '9', missing: true },
    ],
  }));
  assert.deepEqual(createRecents({ file }).list(), [{
    id: bookId(root), root, name: 'shop', lastOpened: 0, lastTouched: null, branch: null, openChanges: 0, todos: 0, missing: false,
  }]);
});

test('keeps a broken file aside', (t) => {
  quietly(t);
  for (const content of ['{ "books": [', 'null', '{"books":{}}']) {
    const file = path.join(tempDir(t), 'shelf.json');
    fs.writeFileSync(file, content);
    assert.deepEqual(createRecents({ file }).list(), []);
    assert.equal(fs.readFileSync(`${file}.broken`, 'utf8'), content);
  }
});

test('works on when the file cannot be written', (t) => {
  quietly(t);
  const dir = tempDir(t);
  fs.writeFileSync(path.join(dir, 'in-the-way'), '');
  const shelf = createRecents({ file: path.join(dir, 'in-the-way', 'shelf.json') });
  shelf.add(briefing(path.join(dir, 'shop')), 1);
  assert.deepEqual(names(shelf), ['shop']);
});

test('asks the disk which projects are missing, and never saves the answer', async (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, 'shelf.json');
  const here = path.join(dir, 'here');
  fs.mkdirSync(here);
  const shelf = createRecents({ file });
  shelf.add(briefing(path.join(dir, 'gone')), 1);
  shelf.add(briefing(here), 2);
  await shelf.check();
  assert.deepEqual(shelf.list().map((b) => b.missing), [false, true]);
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /missing/);
});

test('hands out copies, not its own state', (t) => {
  const dir = tempDir(t);
  const shelf = createRecents({ file: path.join(dir, 'shelf.json') });
  shelf.add(briefing(path.join(dir, 'shop')), 1);
  shelf.list()[0].name = 'changed';
  assert.deepEqual(names(shelf), ['shop']);
});
