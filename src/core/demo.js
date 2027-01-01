// A pretend machine for `npm run demo`, screenshots and window tests. It touches no files. Shapes
// follow docs/CONTRACT.md, and the summaries are written by the same code as the real ones.
const crypto = require('node:crypto');

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const sha = (text) => crypto.createHash('sha1').update(text).digest('hex');

// [subject, how long ago, files, added, removed, folder most of it is in, author when it is not you]
function commits(name, now, list) {
  return list.map(([subject, ago, files, added, removed, area = null, author]) => {
    const hash = sha(`${name} ${subject} ${ago}`);
    return { hash, short: hash.slice(0, 7), subject, author: author || 'You', mine: !author, date: now - ago, files, added, removed, area };
  });
}

// [status, path, how long ago, added, removed, staged, partly]
function changes(now, list, total = list.length) {
  const files = list.slice(0, 200).map(([status, path, ago, added = null, removed = null, staged = false, partly = false]) => ({
    id: `c${sha(path).slice(0, 8)}`, path, status, staged, partly, added, removed, modified: status === 'D' ? null : now - ago,
  }));
  const count = (test) => files.filter(test).length;
  const untracked = count((f) => f.status === '?');
  const conflicted = count((f) => f.status === 'U');
  const staged = count((f) => f.staged);
  return { staged, unstaged: total - staged - untracked - conflicted, untracked, conflicted, total, files };
}

// [tag, text, file, line]
function todos(open, list, { total = list.length, capped = false } = {}) {
  const changed = new Set(open.files.map((f) => f.path));
  const items = list.map(([tag, text, file, line]) => ({ tag, text, file, line, changed: changed.has(file) }))
    .sort((a, b) => Number(b.changed) - Number(a.changed))
    .slice(0, 200).map((item) => ({ id: `t${sha(`${item.file} ${item.line} ${item.text}`).slice(0, 8)}`, ...item }));
  return { total, capped, items };
}

function project(name, now, over = {}) {
  const { folder = '~/code', log = [], open = [], openTotal, left = [], leftTotal, capped, ...rest } = over;
  const root = `${folder}/${name}`;
  const c = changes(now, open, openTotal);
  const history = commits(name, now, log);
  const touched = [...history.filter((x) => x.mine).map((x) => x.date), ...c.files.map((f) => f.modified)].filter(Boolean);
  return {
    id: sha(root).slice(0, 12), root, name, remote: `github.com/you/${name}`,
    branch: 'main', detached: false, upstream: 'origin/main', upstreamState: rest.upstream === null ? null : 'remote',
    ahead: rest.upstream === null ? null : 0, behind: rest.upstream === null ? null : 0, identity: true, stashes: 0, operation: null,
    commits: history, changes: c, todos: todos(c, left, { total: leftTotal, capped }),
    lastTouched: touched.length ? Math.max(...touched) : null,
    summary: '', warnings: [], readAt: now, ...rest,
  };
}

// The tile generator redrew every tile at once: what a very long list looks like.
function manyTiles() {
  const list = [
    ['M', 'src/render/contours.rs', 3 * DAY, 88, 41], ['M', 'src/render/palette.rs', 3 * DAY, 23, 9],
    ['M', 'Cargo.lock', 3 * DAY, 210, 164], ['?', 'notes/alps-artifacts.md', 3 * DAY], ['?', 'vendor/fonts/', 3 * DAY],
  ];
  for (let z = 6; list.length < 260; z++) {
    for (let x = 0; x < 16; x++) list.push(['M', `tiles/terrain/${z}/${x}/${(x * 7 + z) % 19}.png`, 3 * DAY + list.length * 1000]);
  }
  return list.slice(0, 260);
}

function manyTodos() {
  const files = ['src/render/contours.rs', 'src/render/labels.rs', 'src/tiles/cache.rs', 'src/tiles/queue.rs', 'src/main.rs'];
  const texts = ['join contour lines that cross a tile edge', 'labels overlap on ridges', 'evict by size, not by count',
    'retry a tile that timed out', 'read the zoom range from the config', 'this allocates on every row'];
  const tags = ['TODO', 'FIXME', 'TODO', 'HACK', 'TODO', 'XXX'];
  return Array.from({ length: 200 }, (_, i) => [tags[i % 6], texts[i % 6], files[i % 5], 14 + i * 9]);
}

function projects(now) {
  return [
    project('shop', now, {
      branch: 'feat/vouchers', upstream: 'origin/feat/vouchers', ahead: 2, stashes: 1,
      open: [
        ['M', 'src/cart/totals.js', 50 * MINUTE, 34, 12, true, true], ['M', 'src/cart/voucher.js', 55 * MINUTE, 61, 4],
        ['?', 'tests/voucher-expiry.test.js', 70 * MINUTE], ['M', 'src/checkout/summary.jsx', 2 * HOUR, 9, 2],
        ['D', 'src/cart/legacy-discount.js', 2 * HOUR, 0, 118, true],
      ],
      log: [
        ['feat(cart): apply a voucher to the basket total', 3 * HOUR, 4, 96, 21, 'src/cart'],
        ['feat(cart): read vouchers from the API', 5 * HOUR, 3, 74, 6, 'src/cart'],
        ['test(cart): cover rounding to the nearest cent', DAY + HOUR, 1, 42, 0, 'tests'],
        ['fix(checkout): keep the address when payment fails', 2 * DAY, 2, 18, 9, 'src/checkout'],
        ['chore: update dependencies', 3 * DAY, 2, 340, 288, null, 'Priya Nair'],
        ['feat(search): suggest products while typing', 4 * DAY, 6, 180, 32, null, 'Priya Nair'],
        ['perf(images): load product photos lazily', 6 * DAY, 3, 25, 14],
        ['docs: explain how to run the checkout locally', 8 * DAY, 1, 31, 3],
        ['refactor(cart): move totals out of the component', 9 * DAY, 5, 120, 133, 'src/cart'],
        ['ci: run the tests on every pull request', 12 * DAY, 1, 24, 0, null, 'Tom Okafor'],
      ],
      left: [
        ['TODO', 'apply the voucher before tax, not after', 'src/cart/totals.js', 88],
        ['FIXME', 'a voucher worth more than the basket gives a negative total', 'src/cart/totals.js', 131],
        ['TODO', 'say why a voucher was refused', 'src/cart/voucher.js', 42],
        ['HACK', 'the API sends dates without a time zone, so they are read as UTC', 'src/cart/voucher.js', 67],
        ['TODO', 'show the saving next to the total', 'src/checkout/summary.jsx', 25],
        ['BUG', 'the basket empties when two tabs are open', 'src/cart/store.js', 19],
        ['TODO', 'debounce the address lookup', 'src/checkout/address.jsx', 54],
        ['TODO', 'remove once everyone is on the new session cookie', 'src/auth/session.js', 12],
        ['XXX', 'is this still called from the newsletter page?', 'src/auth/session.js', 77],
        ['TASK', 'Write the refund flow', 'docs/PLAN.md', 31],
        ['TASK', 'Ask Priya about gift cards', 'docs/PLAN.md', 32],
        ['TODO', 'paginate past 100 orders', 'src/orders/list.jsx', 40],
      ],
    }),

    project('ledger', now, {
      folder: '~/source/repos', branch: 'feat/exchange-rates', upstream: 'origin/feat/exchange-rates', ahead: 1, behind: 3, operation: 'merge',
      open: [
        ['U', 'src/main/java/ledger/rates/RateTable.java', 20 * HOUR], ['U', 'pom.xml', 20 * HOUR],
        ['M', 'src/main/java/ledger/Entry.java', 21 * HOUR, 12, 5, true], ['M', 'README.md', 22 * HOUR, 3, 1, true],
      ],
      log: [
        ['feat(rates): fetch daily rates from the central bank', 22 * HOUR, 5, 210, 14, 'src/main/java/ledger'],
        ['refactor: split Entry from Account', 3 * DAY, 7, 164, 151, 'src/main/java/ledger'],
        ['fix: round half to even everywhere', 4 * DAY, 3, 22, 19, 'src/main/java/ledger'],
        ['Bump junit from 5.12 to 5.13', 6 * DAY, 1, 1, 1, null, 'dependabot[bot]'],
      ],
      left: [
        ['TODO', 'what to do on days the bank publishes nothing?', 'src/main/java/ledger/rates/RateTable.java', 103],
        ['TODO', 'make the currency final', 'src/main/java/ledger/Entry.java', 18],
        ['FIXME', 'fails for amounts over 2^53', 'src/main/java/ledger/Json.java', 61],
      ],
    }),

    project('atlas-tiles', now, {
      branch: 'redraw-terrain', upstream: null, open: manyTiles(), openTotal: 260, left: manyTodos(), leftTotal: 2000, capped: true,
      log: [
        ['Redraw terrain with softer contours', 3 * DAY + HOUR, 4, 302, 77, 'src/render'],
        ['Cache tiles on disk between runs', 9 * DAY, 3, 140, 12],
        ['Use one queue per zoom level', 10 * DAY, 2, 66, 48],
      ],
    }),

    project('tidy-notes', now, {
      log: [
        ['chore: release 1.4.0', 6 * DAY, 2, 14, 2],
        ['feat(editor): paste images straight into a note', 6 * DAY + 3 * HOUR, 5, 133, 20, 'src/editor'],
        ['fix(sync): keep both versions when two edits clash', 8 * DAY, 4, 87, 31, 'src/sync'],
        ['docs: add a page about keyboard shortcuts', 11 * DAY, 1, 58, 0],
      ],
    }),

    project('hello-rust', now, {
      remote: null, upstream: null,
      open: [['?', 'Cargo.toml', 25 * MINUTE], ['?', 'src/main.rs', 25 * MINUTE], ['?', '.gitignore', 26 * MINUTE]],
      left: [['TODO', 'parse the arguments', 'src/main.rs', 4]],
    }),

    project('multi-user-task-management-with-collaborative-documents', now, {
      folder: '~/OneDrive/Documents/GitHub', branch: 'feature/PROJ-1482-index-cards-for-the-weekly-planning-board', upstream: null,
      open: [
        ['R', 'packages/collaborative-documents/src/synchronisation/OperationalTransformationQueue.ts', 16 * DAY, 4, 4],
        ['A', 'packages/board/src/IndexCard.tsx', 16 * DAY, 97, 0, true],
      ],
      log: [
        ['feat(board): lay out the weekly planning board as index cards that can be dragged between days, people and projects without losing their order', 16 * DAY, 11, 640, 205, 'packages/board'],
        ['wip', 17 * DAY, 2, 31, 8],
        ['Merge pull request #212 from team/board-columns', 19 * DAY, 0, 0, 0, null, 'Maximiliane Oberhuber-Castellanos'],
      ],
      left: [
        ['TODO', 'the queue keeps growing while the connection is down, which is fine for a minute and not fine for a flight across the Atlantic, so cap it and tell the person what was dropped', 'packages/collaborative-documents/src/synchronisation/OperationalTransformationQueue.ts', 1204],
        ['HACK', 'https://example.com/a/very/long/link/that/never/breaks/anywhere/because/it/has/no/spaces/in/it/at/all', 'packages/board/src/IndexCard.tsx', 9],
      ],
    }),

    project('field-guide', now, {
      behind: 6, stashes: 2, warnings: ['TODOs could not be read: git took too long to list the files.'],
      log: [
        ['Add 40 warblers', 2 * DAY, 41, 1900, 4, 'species', 'Ana Ruiz'],
        ['Fix the range map of the crested tit', 4 * DAY, 2, 12, 12, 'species', 'Ana Ruiz'],
        ['feat(audio): play a song on the species page', 41 * DAY, 6, 154, 11, 'app/audio'],
        ['style: one heading size for every species', 43 * DAY, 2, 20, 26],
      ],
    }),

    project('night-sky', now, {
      branch: null, detached: true, upstream: null, operation: 'bisect',
      log: [
        ['Draw the Milky Way from real star counts', 74 * DAY, 3, 211, 90],
        ['Speed up the constellation lines', 76 * DAY, 2, 44, 61],
        ['Show planets at their true brightness', 80 * DAY, 4, 73, 18],
      ],
      left: [
        ['TODO', 'Pluto', 'src/planets.py', 212],
        ['XXX', 'magic number, from the almanac', 'src/planets.py', 90],
        ['TODO', 'leap seconds', 'src/time.py', 33],
        ['FIXME', '', 'src/time.py', 58],
      ],
    }),
  ];
}

// A project whose folder was moved since it was last open.
const MOVED = { name: 'old-portfolio', root: '~/Desktop/old-portfolio', branch: 'main', openChanges: 2, todos: 5 };

function createDemoWorld({ now = Date.now() } = {}) {
  const time = typeof now === 'function' ? now : () => now;
  const start = time();
  const openedAgo = [2 * HOUR, 20 * HOUR, 3 * DAY, 6 * DAY, 26 * MINUTE, 16 * DAY, 33 * DAY, 70 * DAY];

  const books = projects(start).map((b, i) => ({
    id: b.id, root: b.root, name: b.name, lastOpened: start - openedAgo[i], lastTouched: b.lastTouched, branch: b.branch,
    openChanges: b.changes.total, todos: b.todos.total, missing: false,
  }));
  books.push({ id: sha(MOVED.root).slice(0, 12), ...MOVED, lastOpened: start - 95 * DAY, lastTouched: start - 96 * DAY, missing: true });
  books.sort((a, b) => b.lastOpened - a.lastOpened);

  return {
    shelf: () => books.map((b) => ({ ...b })),
    async read(id) {
      const found = projects(start).find((b) => b.id === id);
      if (!found) throw new Error('That folder is not there any more.');
      // Asked for here, so that the shelf alone does not need it.
      const { summarise } = require('./summary');
      found.readAt = time();
      found.summary = summarise(found, { now: found.readAt });
      return found;
    },
  };
}

module.exports = { createDemoWorld };
