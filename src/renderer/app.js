// Ties the window together: state from the main process in, clicks, keys and drops out.
(function () {
  const view = window.view;
  const api = window.whereWasI;
  const { setText } = window.dom;
  const $ = (id) => document.getElementById(id);

  const search = $('search');
  const main = $('main');
  let state = null;
  let absent = null; // the missing book that was asked for
  let hushed = null; // the error its own page already explains
  let rereading = false;

  const ghost = window.createGhost($('ghost'));
  const shelf = window.createShelf({ list: $('books'), tip: $('tip'), below: $('below'), onOpen: openBook, onForget: forget, onPoint: ghost.look });
  const home = window.createHome({ onOpen: openBook });
  const page = window.createPage({
    onChange: (file) => act(() => api.openChange(file.id), `Could not open ${file.path}`),
    onTodo: (todo) => act(() => api.openTodo(todo.id), `Could not open ${todo.file}`),
  });

  // Spoken news for screen readers.
  let sayTimer;
  function say(text) {
    clearTimeout(sayTimer);
    sayTimer = setTimeout(() => setText($('say'), text), 200);
  }

  // Actions -----------------------------------------------------------------
  // Runs one and answers whether it worked. What the main process has to say goes in a toast.
  async function act(run, failed) {
    let result;
    try {
      result = await run();
    } catch (err) {
      result = { ok: false, message: view.cleanError(err) };
    }
    const { ok = true, message = '' } = result || {};
    // An error that is in the state is already on the page, and a cancelled picker says nothing.
    if (!ok && message && !(state && state.error === message)) window.toast({ title: failed, text: message, bad: true });
    else if (ok && message) window.toast({ title: message });
    return ok;
  }

  async function openBook(book) {
    if (!book.missing) {
      setAbsent(null);
      return act(() => api.openBook(book.id), `Could not open ${book.name}`);
    }
    // It may have come back since, so it is asked for all the same.
    let result;
    try { result = await api.openBook(book.id); } catch (err) { result = { ok: false, message: view.cleanError(err) }; }
    if (!result.ok && !result.message) return; // something else was opened meanwhile
    hushed = result.ok ? null : result.message;
    setAbsent(result.ok ? null : book);
    if (!result.ok) $('absent-title').focus({ preventScroll: true });
  }
  function setAbsent(next) {
    absent = next;
    render();
  }

  async function forget(book) {
    const ok = await act(async () => {
      const result = await api.forgetBook(book.id);
      return result.ok ? { ok: true, message: '' } : result;
    }, `Could not take ${book.name} off the shelf`);
    if (!ok) return;
    window.toast({ title: `${book.name} is off the shelf`, text: 'The project itself was not touched. Open its folder to put it back.' });
    if (absent && absent.id === book.id) setAbsent(null);
  }

  async function choose() {
    setAbsent(null);
    await act(() => api.chooseProject(), 'Could not open that folder');
  }

  let copied;
  async function copy() {
    const button = $('copy');
    if (!await act(() => api.copySummary().then((r) => ({ ...r, message: r.ok ? '' : r.message })), 'Could not copy the summary')) return;
    setText(button, 'Copied');
    say('Summary copied');
    clearTimeout(copied);
    copied = setTimeout(() => setText(button, 'Copy summary'), 2000);
  }

  async function reread() {
    rereading = true;
    render();
    await act(() => api.refresh(), 'Could not read the project again');
    rereading = false;
    render();
    if (document.activeElement === document.body) $('refresh').focus({ preventScroll: true }); // a disabled button drops it
  }

  const shelved = (id) => state.shelf.find((b) => b.id === id) || state.current;
  const clicks = {
    choose, 'home-choose': choose, 'absent-choose': choose, copy,
    'absent-forget': () => forget(absent),
    'absent-back': () => { setAbsent(null); focusTitle(); },
    'open-editor': () => act(() => api.openEditor(), 'Could not open the editor'),
    'open-folder': () => act(() => api.openFolder(), 'Could not open the folder'),
    'open-terminal': () => act(() => api.openTerminal(), 'Could not open a terminal'),
    refresh: reread,
    close: () => act(() => api.closeProject(), 'Could not close the project'),
    forget: () => forget(shelved(state.current.id)),
  };
  for (const [id, run] of Object.entries(clicks)) $(id).addEventListener('click', run);

  // Rendering ---------------------------------------------------------------
  function render() {
    if (!state) return;
    const { current, loading, error } = state;
    const query = search.value.trim();
    // Reading the open project again happens quietly; another project dims the page until it is there.
    const again = rereading || Boolean(loading && loading.again);
    const opening = Boolean(loading) && !loading.again;

    setText($('shelf-line'), view.shelfLine(state.shelf));
    $('demo').hidden = !state.demo;
    document.title = current ? `${current.name}, where-was-i` : 'where-was-i';
    $('search-box').hidden = !state.shelf.length && !current;
    search.placeholder = current && !absent ? 'File, TODO or commit' : 'Project or branch';

    shelf.render(state, { openId: absent ? null : current && current.id, query });
    $('absent').hidden = !absent;
    if (absent) {
      setText($('absent-title'), `${absent.name} is not where it was`);
      setText($('absent-text'), `It used to be in ${view.shortPath(absent.root, state.home, state.platform)}. If you moved it, find its folder to put it back on the shelf.`);
    }
    $('home').hidden = Boolean(current || absent);
    home.render(state, query);
    page.render(absent ? { ...state, current: null } : state, query);

    if (error !== hushed) hushed = null;
    $('notice').hidden = !error || error === hushed;
    setText($('notice'), error || '');

    $('refresh').disabled = again;
    setText($('refresh'), again ? 'Reading' : 'Read again');
    main.classList.toggle('waiting', opening);
    setText($('opening'), opening ? `Opening ${loading.name}` : '');

    const mood = opening ? 'leafing' : !current || absent ? 'asleep' : view.allDone(current) ? 'glad' : 'reading';
    ghost.feel(mood, current && view.cover(current.id).cloth);
  }

  function focusTitle() {
    const title = [...main.querySelectorAll('#name, #home-title, #absent-title')].find((n) => n.offsetParent);
    if (title) title.focus({ preventScroll: true });
  }

  function update(next) {
    const was = state;
    const inMain = main.contains(document.activeElement);
    state = next;
    if (absent && !state.shelf.some((b) => b.id === absent.id)) absent = null;
    const id = (s) => (s && s.current ? s.current.id : null);
    if (absent && id(was) !== id(state) && state.current) absent = null;
    // What was searched for was the project, not something in it.
    if (was && id(was) !== id(state)) search.value = '';
    render();
    document.body.classList.add('ready');
    if (!was || id(was) === id(state)) return;
    main.scrollTop = 0;
    // What had the focus is on a page that is gone. A book on the shelf keeps it.
    if (inMain) focusTitle();
    const c = state.current;
    say(c ? `${c.name} is open. ${view.plural(c.changes.total, 'open change')}, ${view.total(c.todos)} TODOs, ${view.plural(c.commits.length, 'commit')}.` : 'No project open');
  }

  // Keys --------------------------------------------------------------------
  search.addEventListener('input', render);
  document.addEventListener('keydown', (event) => {
    if (event.key === '/' && event.target !== search && !$('search-box').hidden) {
      event.preventDefault();
      search.select();
    } else if (event.key === 'Escape' && (event.target === search || search.value)) {
      search.value = '';
      search.blur();
      render();
    } else if (event.target === search && (event.key === 'ArrowDown' || event.key === 'Enter')) {
      const first = [...main.querySelectorAll('button.row')].find((b) => b.offsetParent);
      if (first) { event.preventDefault(); first.focus(); }
    } else if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'o') {
      event.preventDefault();
      choose();
    }
  });

  // A folder dropped anywhere on the window ----------------------------------
  const drop = $('drop');
  let over = 0; // enters and leaves come for every element on the way
  const holdsFiles = (event) => event.dataTransfer && [...event.dataTransfer.types].includes('Files');
  addEventListener('dragenter', (event) => { if (!holdsFiles(event)) return; event.preventDefault(); over += 1; drop.hidden = false; });
  addEventListener('dragleave', (event) => { if (!holdsFiles(event)) return; over = Math.max(0, over - 1); if (!over) drop.hidden = true; });
  addEventListener('dragover', (event) => { event.preventDefault(); if (event.dataTransfer) event.dataTransfer.dropEffect = holdsFiles(event) ? 'copy' : 'none'; });
  addEventListener('drop', (event) => {
    event.preventDefault(); // or the window would leave for the dropped file
    over = 0;
    drop.hidden = true;
    const file = event.dataTransfer && event.dataTransfer.files[0];
    if (!file) return;
    setAbsent(null);
    act(() => api.openDropped(file), `Could not open ${file.name}`);
  });

  // "3 hours ago" has to keep counting while nothing else changes.
  setInterval(() => { if (!document.hidden) render(); }, 60_000);

  api.onState(update);
  api.getState().then((first) => { if (!state && first) update(first); });
})();
