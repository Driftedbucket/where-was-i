const test = require('node:test');
const assert = require('node:assert');
const view = require('../src/renderer/view-helpers');

const { DAY } = view;
const MIN = 60_000;

test('ages read naturally', () => {
  const now = 1_000 * DAY;
  const at = (ms) => view.age(now - ms, now);
  assert.equal(view.age(null, now), '');
  assert.equal(at(20_000), 'just now');
  assert.equal(at(-5 * MIN), 'just now'); // a clock that is a little behind
  assert.equal(at(MIN), '1 minute ago');
  assert.equal(at(59 * MIN), '59 minutes ago');
  assert.equal(at(60 * MIN), '1 hour ago');
  assert.equal(at(DAY), 'yesterday');
  assert.equal(at(12 * DAY), '12 days ago');
  assert.equal(at(95 * DAY), '3 months ago');
  assert.equal(at(364 * DAY), '12 months ago');
  assert.equal(at(400 * DAY), 'a year ago');
  assert.equal(at(800 * DAY), '2 years ago');
});

test('plural picks the right word', () => {
  assert.equal(view.plural(1, 'commit'), '1 commit');
  assert.equal(view.plural(0, 'commit'), '0 commits');
  assert.equal(view.plural(2, 'stash', 'stashes'), '2 stashes');
});

test('paths are shortened to ~ only inside the home folder', () => {
  assert.equal(view.shortPath('C:\\Users\\me\\code\\shop', 'c:\\users\\me', 'win32'), '~\\code\\shop');
  assert.equal(view.shortPath('/home/me/shop', '/home/me/', 'linux'), '~/shop');
  assert.equal(view.shortPath('/home/me', '/home/me', 'linux'), '~');
  assert.equal(view.shortPath('/home/meg/shop', '/home/me', 'linux'), '/home/meg/shop');
  assert.equal(view.shortPath('/Home/me/shop', '/home/me', 'linux'), '/Home/me/shop');
  assert.equal(view.shortPath('~/code/shop', '', 'linux'), '~/code/shop');
});

test('errors lose the words Electron adds', () => {
  assert.equal(view.cleanError(new Error("Error invoking remote method 'book:open': Error: That folder is not there any more.")), 'That folder is not there any more.');
  assert.equal(view.cleanError(new Error('Plain')), 'Plain');
  assert.equal(view.cleanError(undefined), 'Something went wrong.');
});

test('a path comes apart before its file name', () => {
  assert.deepEqual(view.splitPath('src/cart/total.js'), { dir: 'src/cart', name: '/total.js' });
  assert.deepEqual(view.splitPath('README.md'), { dir: '', name: 'README.md' });
});

// The shelf

const book = (over = {}) => ({ id: 'a1b2c3d4e5f6', name: 'shop', openChanges: 0, todos: 0, missing: false, ...over });

function contrast(a, b) {
  const light = (hex) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test('a book looks the same every time, and books differ', () => {
  assert.deepEqual(view.cover('a1b2c3d4e5f6'), view.cover('a1b2c3d4e5f6'));
  const cloths = new Set(Array.from({ length: 200 }, (_, i) => view.cover(`book ${i}`).cloth));
  assert.equal(cloths.size, view.CLOTHS.length);
  for (let i = 0; i < 200; i++) {
    const { tall } = view.cover(`book ${i}`);
    assert.ok(tall >= 0.84 && tall <= 1);
  }
});

test('cream lettering reads on every cloth', () => {
  for (const cloth of view.CLOTHS) assert.ok(contrast(cloth, '#fbeedd') >= 4.5, `${cloth} ${contrast(cloth, '#fbeedd')}`);
});

test('more TODOs make a thicker book and more changes a longer ribbon, within limits', () => {
  assert.ok(view.thickness(0) < view.thickness(5) && view.thickness(5) < view.thickness(60));
  assert.equal(view.thickness(150), view.thickness(90_000));
  assert.equal(view.ribbon(0), 0);
  assert.ok(view.ribbon(1) > 0 && view.ribbon(1) < view.ribbon(20));
  assert.equal(view.ribbon(200), view.ribbon(5_000));
});

test('books stand by name, whatever was opened last', () => {
  const books = [book({ id: '2', name: 'shop' }), book({ id: '3', name: 'Atlas' }), book({ id: '1', name: 'shop' }), book({ id: '4', name: 'atlas 10' }), book({ id: '5', name: 'atlas 9' })];
  const before = [...books];
  assert.deepEqual(view.shelve(books).map((b) => b.id), ['3', '5', '4', '1', '2']);
  assert.deepEqual(books, before);
});

test('a book says what is open in it', () => {
  assert.equal(view.bookFacts(book()), 'nothing open');
  assert.equal(view.bookFacts(book({ openChanges: 1, todos: 31 })), '1 open change, 31 TODOs');
  assert.equal(view.bookFacts(book({ missing: true, todos: 3 })), 'not where it was');
  assert.equal(view.shelfLine([]), 'Pick up where you left off');
  assert.equal(view.shelfLine([book({ openChanges: 2 }), book()]), '2 projects on the shelf, 1 with open changes');
  assert.equal(view.shelfLine([book({ openChanges: 2, missing: true })]), '1 project on the shelf, none with open changes');
});
