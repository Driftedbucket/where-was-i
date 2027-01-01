// Pure helpers for the window. Loaded as a plain script in the page and with require() in tests.
(function (root) {
  const MINUTE = 60_000;
  const DAY = 86_400_000;

  // Words -------------------------------------------------------------------
  function plural(n, one, many = `${one}s`) {
    return `${n} ${n === 1 ? one : many}`;
  }

  // "just now", "5 minutes ago", "yesterday", "12 days ago", "3 months ago".
  function age(then, now) {
    if (!then) return '';
    const minutes = Math.floor((now - then) / MINUTE);
    if (minutes < 1) return 'just now';
    if (minutes < 60) return `${plural(minutes, 'minute')} ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${plural(hours, 'hour')} ago`;
    const days = Math.floor(hours / 24);
    if (days === 1) return 'yesterday';
    if (days < 60) return `${days} days ago`;
    const months = Math.floor(days / 30);
    if (days < 365) return `${months} months ago`;
    const years = Math.floor(days / 365);
    return years === 1 ? 'a year ago' : `${years} years ago`;
  }

  // The home folder is written ~, as everywhere else a developer meets it.
  function shortPath(path, home, platform) {
    if (!path || !home) return path || '';
    const same = (a, b) => (platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
    const trimmed = home.replace(/[\\/]+$/, '');
    if (!same(path.slice(0, trimmed.length), trimmed)) return path;
    const rest = path.slice(trimmed.length);
    return rest === '' || /^[\\/]/.test(rest) ? `~${rest}` : path;
  }

  // Electron puts its own words in front of what the main process threw.
  function cleanError(err) {
    const text = String((err && err.message) || err || '');
    return text.replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, '') || 'Something went wrong.';
  }

  // Folder and file name apart, so the name stays whole when the folder has to be cut.
  function splitPath(path) {
    const at = path.lastIndexOf('/');
    return at < 0 ? { dir: '', name: path } : { dir: path.slice(0, at), name: path.slice(at) };
  }

  // The shelf ---------------------------------------------------------------
  // A steady number from a name, so a book looks the same every time.
  function hash(text) {
    let h = 2166136261;
    for (const c of String(text)) h = Math.imul(h ^ c.codePointAt(0), 16777619);
    return (h ^ (h >>> 15)) >>> 0;
  }

  // Book cloth: dark enough for the cream lettering, and none of them the red of the ribbons.
  const CLOTHS = ['#2f6353', '#1f6273', '#3f5793', '#70427c', '#7a4d38', '#62652b', '#93502a', '#8c3f6b', '#554a93', '#80601a'];

  // How a project's book looks: its cloth, the gilt on its spine and how tall it stands.
  function cover(id) {
    const h = hash(id);
    return { cloth: CLOTHS[h % CLOTHS.length], gilt: (h >>> 8) % 4, tall: 0.84 + ((h >>> 12) % 9) * 0.02 };
  }

  // Counts run from none to thousands, so both measures below grow on a log scale.
  const towards = (n, many) => Math.min(1, Math.log1p(Math.max(0, n || 0)) / Math.log1p(many));

  // Thickness in px: the more unfinished TODOs, the thicker the book.
  const thickness = (todos) => Math.round(32 + 30 * towards(todos, 150));

  // How far the ribbon hangs out below its book in px, 0 when nothing is open.
  const ribbon = (changes) => (changes > 0 ? Math.round(18 + 24 * towards(changes, 200)) : 0);

  // Books keep their places, by name, so the one you just opened does not jump to the front.
  function shelve(books) {
    return [...books].sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base', numeric: true }) || (a.id < b.id ? -1 : 1));
  }

  function bookFacts(book) {
    if (book.missing) return 'not where it was';
    const parts = [];
    if (book.openChanges) parts.push(plural(book.openChanges, 'open change'));
    if (book.todos) parts.push(plural(book.todos, 'TODO'));
    return parts.join(', ') || 'nothing open';
  }

  function shelfLine(shelf) {
    if (!shelf.length) return 'Pick up where you left off';
    const open = shelf.filter((b) => !b.missing && b.openChanges).length;
    return `${plural(shelf.length, 'project')} on the shelf, ${open ? `${open} with open changes` : 'none with open changes'}`;
  }

  const view = { DAY, plural, age, shortPath, cleanError, splitPath,
    hash, CLOTHS, cover, thickness, ribbon, shelve, bookFacts, shelfLine };
  if (typeof module !== 'undefined' && module.exports) module.exports = view;
  else root.view = view;
})(typeof window === 'undefined' ? globalThis : window);
