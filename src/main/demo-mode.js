// What the session uses in place of the real things with --demo: the pretend projects of
// src/core/demo.js. Nothing is opened, and the shelf is forgotten when the window closes.
function createDemoParts(world) {
  let books = world.shelf();
  const fields = ({ branch, lastTouched, changes, todos }) => ({ branch, lastTouched, openChanges: changes.total, todos: todos.total });

  const recents = {
    list: () => books.map((book) => ({ ...book })),
    find: (id) => books.find((b) => b.id === id) || null,
    add(briefing, now) {
      const book = { ...recents.find(briefing.id), ...fields(briefing), lastOpened: now };
      books = [book, ...books.filter((b) => b.id !== briefing.id)];
    },
    update(briefing) {
      books = books.map((b) => (b.id === briefing.id ? { ...b, ...fields(briefing) } : b));
    },
    forget(id) {
      const before = books.length;
      books = books.filter((b) => b.id !== id);
      return books.length < before;
    },
    check: async () => {},
  };

  const pretend = async () => ({ ok: true, message: 'Demo mode: nothing was opened.' });
  return {
    demo: true,
    recents,
    // The pretend projects are only known by their roots from here on.
    locate: async (root) => root,
    readBriefing(root) {
      const book = world.shelf().find((b) => b.root === root);
      if (!book) throw new Error('That project is not part of the demo.');
      return world.read(book.id);
    },
    openers: { openFile: pretend, openFolder: pretend, openEditor: pretend, openTerminal: pretend },
  };
}

module.exports = { createDemoParts };
