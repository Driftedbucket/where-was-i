// The shelf: the projects opened before, in userData/shelf.json. See docs/CONTRACT.md.
const fs = require('fs');
const path = require('path');
const { createHash } = require('crypto');

const MAX_BOOKS = 24;

// The same id a briefing of this root gets.
const bookId = (root) => createHash('sha1').update(root).digest('hex').slice(0, 12);

const text = (value) => (typeof value === 'string' && value ? value : null);
const time = (value) => (Number.isFinite(value) && value > 0 ? value : null);
const count = (value) => (Number.isInteger(value) && value > 0 ? value : 0);

// Values fall back one by one, so a hand edit gone wrong loses only that value. A book without a
// usable root is no book.
function normaliseBook(raw, p) {
  if (!raw || typeof raw !== 'object' || typeof raw.root !== 'string' || !p.isAbsolute(raw.root)) return null;
  const root = p.normalize(raw.root);
  return {
    id: bookId(root),
    root,
    name: text(raw.name) || p.basename(root) || root,
    lastOpened: time(raw.lastOpened) || 0,
    lastTouched: time(raw.lastTouched),
    branch: text(raw.branch),
    openChanges: count(raw.openChanges),
    todos: count(raw.todos),
    missing: false,
  };
}

async function isFolder(folder) {
  try {
    return (await fs.promises.stat(folder)).isDirectory();
  } catch {
    return false;
  }
}

function createRecents({ file, platform = process.platform, fsys = fs, folderExists = isFolder }) {
  const p = platform === 'win32' ? path.win32 : path.posix;
  // Windows does not tell C:\Code from c:\code, so neither may the shelf.
  const key = (root) => (platform === 'win32' ? root.toLowerCase() : root);

  function tidy(list) {
    const seen = new Set();
    return list
      .filter((book) => book && !seen.has(key(book.root)) && seen.add(key(book.root)))
      .slice(0, MAX_BOOKS);
  }

  function load() {
    let content;
    try {
      content = fsys.readFileSync(file, 'utf8');
    } catch (err) {
      if (err.code !== 'ENOENT') console.error('where-was-i: could not read the shelf:', err.message);
      return [];
    }
    try {
      const { books } = JSON.parse(content);
      if (!Array.isArray(books)) throw new Error('it holds no list of books');
      return tidy(books.map((raw) => normaliseBook(raw, p)).filter(Boolean).sort((a, b) => b.lastOpened - a.lastOpened));
    } catch (err) {
      // Kept next to the new one, in case it is worth repairing by hand.
      console.error('where-was-i: the shelf file is broken, starting an empty one:', err.message);
      try { fsys.renameSync(file, `${file}.broken`); } catch { /* best effort */ }
      return [];
    }
  }

  let books = load();

  // Written beside the real file and renamed over it, so a crash mid-write never leaves half a file.
  // A shelf that cannot be saved still works until the app closes, so this only reports.
  function save() {
    const temp = `${file}.${process.pid}.tmp`;
    try {
      fsys.mkdirSync(path.dirname(file), { recursive: true });
      // Whether a folder is missing is asked of the disk each time, never remembered.
      const saved = books.map(({ missing, ...book }) => book);
      fsys.writeFileSync(temp, JSON.stringify({ books: saved }, null, 2) + '\n');
      fsys.renameSync(temp, file);
    } catch (err) {
      console.error('where-was-i: could not save the shelf:', err.message);
      try { fsys.rmSync(temp, { force: true }); } catch { /* best effort */ }
    }
  }

  const indexOf = (root) => books.findIndex((b) => key(b.root) === key(p.normalize(root)));

  // A part that could not be read is not empty: the book keeps what it said before.
  function fromBriefing(briefing, lastOpened) {
    const before = books[indexOf(briefing.root)] || {};
    const unread = (part) => (briefing.warnings || []).some((w) => w.startsWith(part));
    const status = unread('Open changes') ? before : { branch: briefing.branch, openChanges: briefing.changes.total };
    return normaliseBook({
      root: briefing.root,
      name: briefing.name,
      lastOpened,
      lastTouched: briefing.lastTouched || before.lastTouched,
      branch: status.branch,
      openChanges: status.openChanges,
      todos: unread('TODOs') ? before.todos : briefing.todos.total,
    }, p);
  }

  return {
    list: () => books.map((book) => ({ ...book })),
    find(id) {
      const book = books.find((b) => b.id === id);
      return book ? { ...book } : null;
    },
    // A project was opened: it goes to the front.
    add(briefing, now = Date.now()) {
      books = tidy([fromBriefing(briefing, now), ...books]);
      save();
    },
    // It was only read again: it keeps its place, and one taken off the shelf stays off.
    update(briefing) {
      const index = indexOf(briefing.root);
      if (index === -1) return;
      books[index] = fromBriefing(briefing, books[index].lastOpened);
      save();
    },
    forget(id) {
      const left = books.filter((b) => b.id !== id);
      if (left.length === books.length) return false;
      books = left;
      save();
      return true;
    },
    // Looks which folders are still there. Not done by list(): a network drive that is gone can
    // take many seconds to say so, and the window must not wait for it.
    async check() {
      await Promise.all(books.map(async (book) => { book.missing = !(await folderExists(book.root)); }));
    },
  };
}

module.exports = { createRecents, bookId, MAX_BOOKS };
