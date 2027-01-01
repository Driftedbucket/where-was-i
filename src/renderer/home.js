// What the right side shows while no project is open: the shelf as a list, last opened first, or
// how to begin when there is nothing on it yet.
(function () {
  const view = window.view;
  const { el, button, sync, setText } = window.dom;
  const $ = (id) => document.getElementById(id);

  window.createHome = function createHome({ onOpen }) {
    const now = () => Date.now();
    function makeRow() {
      let book;
      const node = el('li');
      const row = button('row recent-row', undefined, () => onOpen(book));
      const name = el('b', 'recent-name');
      const where = el('span', 'recent-branch');
      const facts = el('span', 'recent-facts');
      const when = el('span', 'recent-when');
      row.append(el('i', 'swatch'), name, where, facts, when);
      node.append(row);
      return {
        node,
        update(next) {
          book = next;
          row.style.setProperty('--cloth', view.cover(book.id).cloth);
          row.classList.toggle('missing', Boolean(book.missing));
          row.classList.toggle('open-work', !book.missing && book.openChanges > 0);
          setText(name, book.name);
          setText(where, book.missing ? 'The folder has moved or is gone' : book.branch || 'No branch checked out');
          setText(facts, book.missing ? '' : view.bookFacts(book));
          setText(when, book.lastTouched ? `worked on ${view.age(book.lastTouched, now())}` : 'not worked on yet');
        },
      };
    }

    return {
      render(state, query) {
        const { shelf } = state;
        const some = shelf.length > 0;
        setText($('home-title'), some ? 'Where were you?' : 'Your shelf is empty');
        setText($('home-text'), some ? 'Take a book off the shelf, or drop a folder on this window to add one.'
          : 'Open a project folder to see your last commits, open changes and unfinished TODOs. Nothing in it is changed.');
        $('home').classList.toggle('first', !some);
        $('home-choose').hidden = $('home-drop').hidden = some;
        const found = shelf.filter((b) => view.matches(query, b.name, b.branch));
        sync($('recent'), found, (b) => b.id, makeRow);
        $('home-none').hidden = !some || found.length > 0;
        setText($('home-none'), `No project matches \u201c${query}\u201d.`);
      },
    };
  };
})();
