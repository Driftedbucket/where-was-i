const path = require('path');

const done = (message = '') => ({ ok: true, message });
const failed = (message) => ({ ok: false, message });
// A newer request took over, or there was nothing to do. Nothing worth telling.
const NOTHING = failed('');
const NOTHING_OPEN = failed('No project is open.');
const WAKE_MS = 5000; // coming back to the window reads again, unless that just happened
const ONLY_DEMO = failed('Demo mode: only the pretend projects can be opened.');
const NOT_ON_SHELF = failed('That project is no longer on the shelf.');

// What went wrong, as a sentence for the window. Our own errors are sentences already; those from
// the system carry a code and get a beginning.
function sentence(err, name) {
  const line = String((err && err.message) || '').split('\n')[0].trim();
  if (!line) return `${name} could not be read.`;
  const full = err.code ? `${name} could not be read: ${line}` : line;
  return /[.!?]$/.test(full) ? full : `${full}.`;
}

// Everything the window can ask for, without Electron.
// locate and readBriefing are Core's, recents is the shelf, openers come from open.js,
// pickFolder() -> path | null, copy(text) fills the clipboard.
function createSession({
  locate, readBriefing, recents, openers, pickFolder, copy, onUpdate = () => {},
  now = Date.now, platform = process.platform, home, demo = false,
}) {
  const p = platform === 'win32' ? path.win32 : path.posix;
  let current = null;
  let loading = null;
  let error = null;
  let errorAbout = null; // id of the open project when the error came from reading it again
  let lastRead = -Infinity;
  let running = null; // { stop, bookId } of the read under way

  const state = () => ({ shelf: recents.list(), current, loading, error, demo, platform, home });
  const update = () => onUpdate(state());

  function cancel() {
    if (running) running.stop.abort();
    running = null;
    loading = null;
  }

  // Only the newest read counts: starting one stops the one before, and whatever that one still
  // answers is dropped. The open briefing stays as it is until the new one is complete.
  // work(signal) -> Briefing, finish(briefing) puts it on the shelf. quiet: nobody asked for it, so
  // the window shows no loading, and an error about something else stays.
  async function read({ name, bookId = null, again = null, quiet = false, work, finish }) {
    cancel();
    const mine = { stop: new AbortController(), bookId };
    running = mine;
    if (!quiet) {
      loading = { name, again: again !== null };
      error = null;
      update();
    }
    try {
      const briefing = await work(mine.stop.signal);
      if (running !== mine) return NOTHING;
      finish(briefing);
      current = briefing;
      if (errorAbout === again) error = null;
      return done();
    } catch (err) {
      if (running !== mine) return NOTHING;
      error = sentence(err, name);
      errorAbout = again;
      checkShelf(); // the book may be one whose folder is gone
      return failed(error);
    } finally {
      if (running === mine) {
        running = null;
        loading = null;
        lastRead = now();
        update();
      }
    }
  }

  async function checkShelf() {
    await recents.check();
    update();
  }

  function open(folder, { name = p.basename(folder) || folder, bookId } = {}) {
    return read({
      name,
      bookId,
      work: async (signal) => readBriefing(await locate(folder, { home }), { now: now(), signal }),
      finish: (briefing) => recents.add(briefing, now()),
    });
  }

  // The project is known, so it is read where it is. It keeps its place on the shelf.
  function readAgain(quiet) {
    const { root, name, id } = current;
    return read({
      name,
      again: id,
      quiet,
      work: (signal) => readBriefing(root, { now: now(), signal }),
      finish: (briefing) => recents.update(briefing),
    });
  }

  function openPath(folder) {
    if (demo) return ONLY_DEMO;
    if (typeof folder !== 'string' || !p.isAbsolute(folder)) return failed('Only a folder on this computer can be opened.');
    return open(folder);
  }

  // The window names files by id only; they are looked up in the briefing it was given.
  async function openListed(list, id, gone) {
    const item = list.find((entry) => entry.id === id);
    return item ? openers.openFile(current.root, item.path || item.file, item.line) : failed(gone);
  }

  const withProject = (work) => async () => (current ? work(current) : NOTHING_OPEN);

  return {
    state,
    checkShelf,
    openPath,
    async chooseProject() {
      if (demo) return ONLY_DEMO;
      const folder = await pickFolder();
      return folder ? openPath(folder) : NOTHING;
    },
    openBook(id) {
      const book = recents.find(id);
      return book ? open(book.root, { name: book.name, bookId: id }) : NOT_ON_SHELF;
    },
    forgetBook(id) {
      // Still being opened, it would be put straight back.
      if (running && running.bookId === id) cancel();
      const gone = recents.forget(id);
      update();
      return gone ? done() : NOT_ON_SHELF;
    },
    refresh: () => (current ? readAgain(false) : NOTHING_OPEN),
    // The window got the focus: whatever was done elsewhere should show.
    async wake() {
      if (running || now() - lastRead < WAKE_MS) return;
      lastRead = now();
      await (current ? readAgain(true) : checkShelf());
    },
    closeProject() {
      cancel();
      current = null;
      error = null;
      update();
      checkShelf();
      return done();
    },
    openChange: async (id) => (current
      ? openListed(current.changes.files, id, 'That change is no longer in the list.') : NOTHING_OPEN),
    openTodo: async (id) => (current
      ? openListed(current.todos.items, id, 'That TODO is no longer in the list.') : NOTHING_OPEN),
    openFolder: withProject(({ root }) => openers.openFolder(root)),
    openEditor: withProject(({ root }) => openers.openEditor(root)),
    openTerminal: withProject(({ root }) => openers.openTerminal(root)),
    copySummary: withProject(({ summary }) => {
      copy(summary);
      return done('Copied the summary.');
    }),
    stop: cancel,
  };
}

module.exports = { createSession, sentence };
