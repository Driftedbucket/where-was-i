// Small helpers every part of the window builds its elements with.
(function () {
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text; // text from a repo is never read as markup
    return node;
  }

  // Writing the same text again would still cost a layout.
  function setText(node, text) {
    if (node.textContent !== text) node.textContent = text;
  }

  function button(className, text, onClick) {
    const node = el('button', className, text);
    node.type = 'button';
    if (onClick) node.addEventListener('click', onClick);
    return node;
  }

  // Draws a list into `parent`, keeping the element of every item that was there before, so a state
  // that arrives while someone reads moves neither their focus nor their place on the page.
  // `make` answers { node, update(item) }.
  const drawn = new WeakMap();
  function sync(parent, items, keyOf, make) {
    const before = drawn.get(parent) || new Map();
    const next = new Map();
    const active = parent.contains(document.activeElement) ? document.activeElement : null;
    const place = active ? [...parent.children].findIndex((n) => n.contains(active)) : -1;

    for (const item of items) {
      let key = keyOf(item);
      while (next.has(key)) key += '\u0000'; // two alike still get an element each
      const row = before.get(key) || make();
      row.update(item);
      next.set(key, row);
    }
    for (const [key, row] of before) if (next.get(key) !== row) row.node.remove();
    let at = parent.firstChild;
    for (const { node } of next.values()) {
      if (node === at) at = at.nextSibling;
      else parent.insertBefore(node, at);
    }
    drawn.set(parent, next);

    if (!active || document.activeElement === active) return;
    if (active.isConnected) return active.focus({ preventScroll: true });
    const near = parent.children[Math.min(place, parent.children.length - 1)];
    const to = near && (near.matches('button') ? near : near.querySelector('button'));
    if (to) to.focus({ preventScroll: true });
  }

  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  window.dom = { el, setText, button, sync, calm };
})();
