// The bookshelf: every project is a book. Its cloth comes from the id, it is thicker with more
// TODOs, and a ribbon hangs out while it has open changes. Arrow keys walk along the shelves.
(function () {
  const view = window.view;
  const { el, button, sync, setText, calm } = window.dom;

  const SHELF_PX = 150; // the least height a shelf takes

  window.createShelf = function createShelf({ list, tip, below, onOpen, onForget, onPoint }) {
    const nook = list.closest('.nook');
    const scroller = list.parentElement;
    const corner = nook.querySelector('.corner');
    const books = new Map(); // button -> book
    let now = Date.now();
    let home = { home: '', platform: '' };
    let here = null; // the book Tab stops at

    function makeBook() {
      const node = el('li', 'slot');
      const spine = button('book', undefined, () => onOpen(books.get(spine)));
      const name = el('span', 'book-name');
      const ribbon = el('span', 'ribbon');
      const count = el('b');
      ribbon.append(count);
      spine.append(el('i', 'gilt'), name, ribbon);
      node.append(spine);
      spine.addEventListener('mouseenter', () => point(spine));
      spine.addEventListener('mouseleave', () => point(null));
      spine.addEventListener('focus', () => { walkTo(spine); if (spine.matches(':focus-visible')) point(spine); });
      spine.addEventListener('blur', () => point(null));
      return {
        node,
        update({ book, open, dim, above }) {
          node.style.zIndex = above; // so that its ribbon falls over the books on the shelf below
          books.set(spine, book);
          const look = view.cover(book.id);
          const hang = book.missing ? 0 : view.ribbon(book.openChanges);
          spine.dataset.gilt = look.gilt;
          spine.classList.toggle('missing', Boolean(book.missing));
          spine.classList.toggle('dim', dim);
          // A short spine holds about nine large letters; longer names get smaller ones.
          spine.classList.toggle('medium', book.name.length > 9 && book.name.length <= 17);
          spine.classList.toggle('long', book.name.length > 17);
          if (open) spine.setAttribute('aria-current', 'page'); else spine.removeAttribute('aria-current');
          spine.setAttribute('aria-label', `${book.name}, ${view.bookFacts(book)}`);
          spine.style.setProperty('--cloth', look.cloth);
          spine.style.setProperty('--thick', `${view.thickness(book.todos)}px`);
          spine.style.setProperty('--tall', look.tall);
          spine.style.setProperty('--hang', `${hang}px`);
          ribbon.hidden = !hang;
          setText(count, book.openChanges > 999 ? '999+' : String(book.openChanges));
          setText(name, book.name);
        },
      };
    }

    // One card says what the book under the pointer, or under the focus, is.
    function point(spine) {
      const book = spine && books.get(spine);
      tip.hidden = !book;
      onPoint(book ? spine : null);
      if (!book) return;
      const [title, path, facts, when] = tip.children;
      setText(title, book.name);
      setText(path, view.shortPath(book.root, home.home, home.platform));
      const said = view.bookFacts(book);
      setText(facts, said[0].toUpperCase() + said.slice(1));
      setText(when, `Last opened ${view.age(book.lastOpened, now)}`);
      const a = nook.getBoundingClientRect();
      const b = spine.getBoundingClientRect();
      const left = b.left - a.left + b.width / 2 - tip.offsetWidth / 2;
      const above = b.top - a.top - tip.offsetHeight - 10;
      const hang = Number.parseFloat(spine.style.getPropertyValue('--hang')) || 0;
      tip.style.left = `${Math.max(8, Math.min(left, a.width - tip.offsetWidth - 8))}px`;
      tip.style.top = `${above >= 6 ? above : b.bottom - a.top + hang + 12}px`;
    }

    // Keyboard ----------------------------------------------------------------
    const spines = () => [...list.querySelectorAll('.book')];
    function walkTo(spine) {
      here = spine;
      for (const s of spines()) s.tabIndex = s === spine ? 0 : -1;
    }
    function step(from, key) {
      const all = spines();
      const at = all.indexOf(from);
      if (key === 'ArrowRight') return all[at + 1];
      if (key === 'ArrowLeft') return all[at - 1];
      if (key === 'Home') return all[0];
      if (key === 'End') return all[all.length - 1];
      // Up and down go to the nearest book on the next shelf.
      const row = (s) => s.parentElement.offsetTop;
      const middle = (s) => s.parentElement.offsetLeft + s.offsetWidth / 2;
      const other = all.filter((s) => (key === 'ArrowDown' ? row(s) > row(from) : row(s) < row(from)));
      if (!other.length) return null;
      const next = key === 'ArrowDown' ? row(other[0]) : row(other[other.length - 1]);
      return other.filter((s) => row(s) === next).sort((a, b) => Math.abs(middle(a) - middle(from)) - Math.abs(middle(b) - middle(from)))[0];
    }
    list.addEventListener('keydown', (event) => {
      const spine = event.target.closest('.book');
      if (!spine) return;
      if (/^(Arrow(Left|Right|Up|Down)|Home|End)$/.test(event.key)) {
        event.preventDefault();
        const to = step(spine, event.key);
        if (to) to.focus();
      } else if (event.key === 'Delete') {
        onForget(books.get(spine));
      }
    });

    // Whole shelves only: the height is shared out, so the last board meets the reading corner.
    function measure() {
      const room = corner.offsetTop;
      if (room <= 0) return;
      const rows = Math.max(1, Math.floor(room / SHELF_PX));
      const tall = Math.floor(room / rows);
      list.style.setProperty('--shelf', `${tall}px`);
      // The last ribbons may hang into the reading corner, but books on shelves further down may not.
      const last = list.lastElementChild;
      scroller.classList.toggle('scrolls', Boolean(last) && last.offsetTop + last.offsetHeight > tall * rows + 1);
      countBelow();
    }
    // Books further down than the case shows are counted where it ends.
    function countBelow() {
      const end = scroller.scrollTop + corner.offsetTop;
      const more = scroller.classList.contains('scrolls') ? [...list.children].filter((n) => n.offsetTop + n.offsetHeight / 2 > end).length : 0;
      below.hidden = !more;
      below.style.top = `${corner.offsetTop}px`;
      setText(below, `${view.plural(more, 'more book')}`);
    }
    below.addEventListener('click', () => scroller.scrollBy({ top: corner.offsetTop, behavior: calm.matches ? 'auto' : 'smooth' }));
    const resized = new ResizeObserver(measure);
    for (const node of [nook, corner, list]) resized.observe(node);
    scroller.addEventListener('scroll', () => { point(null); countBelow(); });

    return {
      render(state, { openId, query }) {
        now = Date.now();
        home = state;
        // A search that is about what is in the project, not about a project, leaves the shelf alone.
        const found = new Set(state.shelf.filter((b) => view.matches(query, b.name, b.branch)));
        const items = view.shelve(state.shelf).map((book, i, all) => ({ book, above: all.length - i, open: book.id === openId, dim: found.size > 0 && !found.has(book) }));
        sync(list, items, ({ book }) => book.id, makeBook);
        measure();
        const all = spines();
        if (!all.includes(here)) walkTo(all.find((s) => s.hasAttribute('aria-current')) || all[0] || null);
        if (!tip.hidden && !list.querySelector('.book:hover, .book:focus-visible')) point(null);
      },
    };
  };
})();
