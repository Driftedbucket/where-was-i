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
  assert.deepEqual(view.splitPath('vendor/fonts/'), { dir: 'vendor', name: '/fonts/' });
  assert.deepEqual(view.splitPath('vendor/'), { dir: '', name: 'vendor/' });
});

test('a bare tag still says something', () => {
  assert.equal(view.todoText({ text: 'buy milk' }), 'buy milk');
  assert.equal(view.todoText({ text: '' }), 'No words, just the tag');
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

// The open project

const briefing = (over = {}) => ({ branch: 'main', detached: false, upstream: 'origin/main', upstreamState: 'remote', remote: 'github.com/me/shop', ahead: 0, behind: 0,
  stashes: 0, operation: null, commits: [{}], changes: { total: 0, conflicted: 0, files: [] }, todos: { total: 0, capped: false, items: [] }, warnings: [], ...over });
const facts = (over) => view.stateFacts(briefing(over)).map((f) => f.text);

test('the state line puts what presses most first', () => {
  assert.deepEqual(facts({}), ['level with origin/main']);
  assert.deepEqual(facts({ operation: 'merge', changes: { conflicted: 2 }, ahead: 2, behind: 1, stashes: 1 }),
    ['A merge is half done', '2 conflicts', '2 to push', '1 to pull', '1 stash']);
  assert.deepEqual(facts({ upstream: null }), ['no upstream set']);
  assert.deepEqual(facts({ upstream: null, remote: null }), ['only on this computer']);
  assert.deepEqual(facts({ upstream: null, remote: null, commits: [] }), []);
  assert.deepEqual(facts({ upstream: null, branch: null, detached: true }), []);
});

test('only a branch level with its own remote copy has nothing to push', () => {
  const gone = { upstreamState: 'gone', ahead: null, behind: null };
  assert.deepEqual(facts(gone), ['no origin/main on the remote, as last fetched']);
  assert.deepEqual(facts({ branch: 'feat', ahead: 1 }), ['1 ahead of origin/main']);
  assert.deepEqual(facts({ branch: 'feat', upstream: 'main', upstreamState: 'local', behind: 2 }), ['2 behind main']);
});

test('a status that could not be read is not told as facts', () => {
  const failed = { branch: null, upstream: null, upstreamState: null, ahead: null, behind: null, warnings: ['Open changes could not be read: x'] };
  assert.deepEqual(facts(failed), []);
  assert.equal(view.branchName(briefing(failed)), 'Branch not known');
});

test('a detached head has no branch to name', () => {
  assert.equal(view.branchName(briefing()), 'main');
  assert.equal(view.branchName(briefing({ branch: null, detached: true })), 'No branch checked out');
});

test('line counts leave out what is zero or unknown', () => {
  assert.deepEqual(view.delta({ added: 12, removed: 3 }).map((d) => d.text), ['+12', '\u22123']);
  assert.deepEqual(view.delta({ added: 0, removed: 3 }).map((d) => d.kind), ['minus']);
  assert.deepEqual(view.delta({ added: null, removed: null }), []);
});

test('conventional subjects come apart, others stay whole', () => {
  assert.deepEqual(view.splitSubject('feat(cart)!: add vouchers'), { type: 'feat', scope: 'cart', breaking: true, text: 'add vouchers' });
  assert.deepEqual(view.splitSubject('Fix: rounding'), { type: 'fix', scope: '', breaking: false, text: 'rounding' });
  assert.equal(view.splitSubject('note: buy milk').type, '');
  assert.equal(view.splitSubject('note: buy milk').text, 'note: buy milk');
  assert.equal(view.splitSubject('fix:').text, 'fix:');
  assert.equal(view.splitSubject('').text, 'No message');
});

test('tags are counted, most pressing first', () => {
  const items = ['TODO', 'XXX', 'TODO', 'FIXME', 'NEW'].map((tag) => ({ tag }));
  assert.deepEqual(view.tagCounts(items), [{ tag: 'FIXME', count: 1 }, { tag: 'TODO', count: 2 }, { tag: 'XXX', count: 1 }, { tag: 'NEW', count: 1 }]);
});

test('search wants every word, in any order', () => {
  assert.ok(view.matches('', 'anything'));
  assert.ok(view.matches('  cart  TAX', 'apply tax', null, 'src/cart.js'));
  assert.ok(!view.matches('cart tax', 'src/cart.js'));
});

test('a list is only cut when that hides more than two', () => {
  const list = Array.from({ length: 9 }, (_, i) => i);
  assert.equal(view.firstFew(list, 6, false).length, 6);
  assert.equal(view.firstFew(list, 7, false).length, 9);
  assert.equal(view.firstFew(list, 6, true).length, 9);
});

test('an empty list says why it is empty', () => {
  assert.equal(view.emptyText('todos', { total: 3, shown: 3 }), '');
  assert.equal(view.emptyText('todos', { total: 3, shown: 0, query: 'tax' }), 'Nothing here matches \u201ctax\u201d.');
  assert.equal(view.emptyText('todos', { total: 0, shown: 0, query: 'tax' }), 'No TODOs left in the code.');
  assert.equal(view.emptyText('commits', { total: 0, shown: 0 }), 'No commits yet.');
  assert.equal(view.emptyText('todos', { total: 0, shown: 0, unread: true }), 'These could not be read.');
  const b = briefing({ warnings: ['TODOs could not be read: too slow'] });
  assert.ok(view.unread(b, 'TODOs') && !view.unread(b, 'Open changes'));
});

test('a project is all done only when nothing at all is left', () => {
  assert.ok(view.allDone(briefing()));
  assert.ok(!view.allDone(briefing({ commits: [] })));
  assert.ok(!view.allDone(briefing({ warnings: ['TODOs could not be read'] })));
  assert.ok(!view.allDone(briefing({ changes: { total: 1 } })));
  assert.equal(view.total({ total: 500, capped: true }), '500+');
  assert.equal(view.total({ total: 3, capped: false }), '3');
});
