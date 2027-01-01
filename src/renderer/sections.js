// The three lists on the page: open changes, unfinished TODOs and the last commits. Each starts
// short, and remembers what was asked of it until another project is opened.
(function () {
  const view = window.view;
  const { el, button, sync, setText } = window.dom;

  function pathInto(node, path, line) {
    const { dir, name } = view.splitPath(path);
    setText(node.children[0], dir);
    node.children[0].hidden = !dir;
    setText(node.children[1], line ? `${name}:${line}` : name);
  }
  function makePath() {
    const node = el('span', 'path');
    node.append(el('span', 'dir'), el('span', 'file'));
    return node;
  }

  function makeChange(onOpen) {
    return () => {
      let file;
      const node = el('li');
      const row = button('row change', undefined, () => onOpen(file));
      const letter = el('span', 'letter');
      const path = makePath();
      const staged = el('span', 'staged', 'staged');
      const delta = el('span', 'delta');
      row.append(letter, path, staged, delta);
      node.append(row);
      return {
        node,
        update(next) {
          file = next;
          setText(letter, file.status);
          letter.dataset.status = file.status;
          pathInto(path, file.path);
          staged.hidden = !file.staged;
          const counts = view.delta(file);
          delta.replaceChildren(...counts.map((c) => el('span', c.kind, c.text)));
          const words = [file.path, view.statusName(file.status).toLowerCase()];
          if (file.staged) words.push('staged');
          if (file.added) words.push(`${file.added} added`);
          if (file.removed) words.push(`${file.removed} removed`);
          row.setAttribute('aria-label', words.join(', '));
          row.title = `${file.path}\n${view.statusName(file.status)}${file.staged ? ', staged' : ''}`;
        },
      };
    };
  }

  function makeTodo(onOpen) {
    return () => {
      let item;
      const node = el('li');
      const row = button('row todo', undefined, () => onOpen(item));
      const tag = el('span', 'tag');
      const text = el('span', 'text');
      const path = makePath();
      row.append(tag, text, path);
      node.append(row);
      return {
        node,
        update(next) {
          item = next;
          setText(tag, item.tag);
          tag.dataset.tag = item.tag;
          setText(text, view.todoText(item));
          text.classList.toggle('bare', !item.text);
          pathInto(path, item.file, item.line);
          row.classList.toggle('changed', item.changed);
          row.title = `${view.todoText(item)}\n${item.file}:${item.line}`;
          row.setAttribute('aria-label', `${item.tag}: ${view.todoText(item)}. ${item.file}, line ${item.line}${item.changed ? ', has open changes' : ''}`);
        },
      };
    };
  }

  function makeCommit(now) {
    return () => {
      const node = el('li', 'row commit');
      const text = el('p', 'subject');
      const type = el('span', 'type');
      const rest = el('span');
      text.append(type, rest);
      const meta = el('p', 'meta');
      const who = el('span', 'who');
      const when = el('span');
      const delta = el('span', 'delta');
      const hash = el('span', 'hash');
      meta.append(who, when, delta, hash);
      node.append(text, meta);
      return {
        node,
        update(c) {
          const s = view.splitSubject(c.subject);
          type.hidden = !s.type;
          setText(type, `${s.type}${s.scope ? ` ${s.scope}` : ''}${s.breaking ? '!' : ''}`);
          setText(rest, s.text);
          node.classList.toggle('theirs', !c.mine);
          who.hidden = c.mine;
          setText(who, c.author);
          setText(when, view.age(c.date, now()));
          when.title = new Date(c.date).toLocaleString();
          delta.replaceChildren(...view.delta(c).map((d) => el('span', d.kind, d.text)));
          setText(hash, c.short);
          node.title = `${c.subject}\n${c.short}${c.files ? `, ${view.plural(c.files, 'file')}` : ''}`;
        },
      };
    };
  }

  // One list with its heading and its "show all".
  function createList({ kind, title, few, make, keyOf, unlisted }) {
    const node = el('section', `part ${kind}`);
    const head = el('h3');
    const count = el('span', 'count');
    const label = el('span', '', title);
    head.id = `${kind}-title`;
    head.tabIndex = -1;
    head.append(label, count);
    const extra = el('div', 'extra');
    const list = el('ul', 'rows');
    const empty = el('p', 'none');
    const foot = el('p', 'more');
    const note = el('span');
    const toggle = button('link', '', () => { all = !all; drawAgain(); if (!all) head.scrollIntoView({ block: 'nearest' }); });
    foot.append(toggle, note);
    node.setAttribute('aria-labelledby', head.id);
    list.setAttribute('aria-labelledby', head.id);
    node.append(head, extra, list, empty, foot);
    let all = false;
    let drawAgain = () => {};

    return {
      node, head, extra,
      reset() { all = false; },
      render(items, { total, whole, query, tag, unread }) {
        drawAgain = () => {
          setText(count, unread && !total ? '' : whole);
          const shown = view.firstFew(items, few, all);
          sync(list, shown, keyOf, make);
          const why = view.emptyText(kind, { total, shown: shown.length, query, tag, unread });
          setText(empty, why);
          empty.hidden = !why;
          list.hidden = !shown.length;
          const cut = items.length - view.firstFew(items, few, false).length;
          toggle.hidden = !cut;
          setText(toggle, all ? 'Show fewer' : `Show all ${items.length}`);
          toggle.setAttribute('aria-expanded', all);
          // Only so many are sent to the window; say so where the list ends.
          const missing = !query && !tag && shown.length === items.length ? unlisted(items.length) : '';
          setText(note, missing);
          foot.hidden = !cut && !missing;
        };
        drawAgain();
      },
    };
  }

  window.createSections = function createSections(box, contents, { onChange, onTodo }) {
    let briefing = null;
    let query = '';
    let tag = null;

    const changes = createList({
      kind: 'changes', title: 'Open changes', few: 6, make: makeChange(onChange), keyOf: (f) => f.path,
      unlisted: (n) => (briefing.changes.total > n ? `The ${n} newest of ${briefing.changes.total} are listed.` : ''),
    });
    const todos = createList({
      kind: 'todos', title: 'Unfinished TODOs', few: 8, make: makeTodo(onTodo), keyOf: (t) => `${t.file} ${t.tag} ${t.text}`,
      unlisted: (n) => (briefing.todos.total > n ? `The first ${n} of ${view.total(briefing.todos)} are listed.` : ''),
    });
    const commits = createList({
      kind: 'commits', title: 'Last commits', few: 5, make: makeCommit(() => Date.now()), keyOf: (c) => c.hash, unlisted: () => '',
    });
    const parts = [[changes, 'Changes'], [todos, 'TODOs'], [commits, 'Commits']];
    box.append(changes.node, todos.node, commits.node);

    // Where the page is one column, these jump to each list.
    const jumps = parts.map(([part, label]) => {
      const count = el('b');
      const jump = button('jump', label, () => {
        part.node.scrollIntoView({ behavior: window.dom.calm.matches ? 'auto' : 'smooth', block: 'start' });
        part.head.focus({ preventScroll: true });
      });
      jump.append(' ', count);
      contents.append(jump);
      return count;
    });

    const chips = el('div', 'chips');
    chips.setAttribute('role', 'group');
    chips.setAttribute('aria-label', 'Show one kind of TODO');
    todos.extra.append(chips);
    function makeChip() {
      let mine;
      const name = el('span');
      const count = el('b');
      const node = button('chip', undefined, () => { tag = mine.tag; render(); });
      node.append(name, count);
      return {
        node,
        update(next) {
          mine = next;
          setText(name, mine.tag || 'All');
          setText(count, String(mine.count));
          node.setAttribute('aria-pressed', mine.tag === tag);
        },
      };
    }

    function render() {
      const b = briefing;
      const { files } = b.changes;
      const { items } = b.todos;
      const files2 = files.filter((f) => view.matches(query, f.path));
      const commits2 = b.commits.filter((c) => view.matches(query, c.subject, c.author, c.short));
      const found = items.filter((t) => view.matches(query, t.text, t.tag, t.file));

      const tags = view.tagCounts(items);
      if (!tags.some((t) => t.tag === tag)) tag = null; // the last of its kind was finished
      chips.hidden = tags.length < 2;
      const counts = new Map(view.tagCounts(found).map((t) => [t.tag, t.count]));
      sync(chips, [{ tag: null, count: query ? found.length : view.total(b.todos) }, ...tags.map((t) => ({ tag: t.tag, count: counts.get(t.tag) || 0 }))], (t) => String(t.tag), makeChip);

      const whole = [String(b.changes.total), view.total(b.todos), String(b.commits.length)];
      changes.render(files2, { total: b.changes.total, whole: whole[0], query, unread: view.unread(b, 'Open changes') });
      todos.render(found.filter((t) => !tag || t.tag === tag), { total: b.todos.total, whole: whole[1], query, tag, unread: view.unread(b, 'TODOs') });
      commits.render(commits2, { total: b.commits.length, whole: whole[2], query, unread: view.unread(b, 'Commits') });
      jumps.forEach((count, i) => setText(count, whole[i]));
      changes.node.classList.toggle('has', b.changes.total > 0);
    }

    return {
      render(next, nextQuery) {
        if (!briefing || next.id !== briefing.id) {
          tag = null;
          for (const [part] of parts) part.reset();
        }
        briefing = next;
        query = nextQuery;
        render();
      },
    };
  };
})();
