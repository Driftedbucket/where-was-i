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

  // A TODO can be the bare tag.
  const todoText = ({ text }) => text || 'No words, just the tag';

  // Folder and file name apart, so the name stays whole when the folder has to be cut.
  function splitPath(path) {
    const at = path.lastIndexOf('/', path.length - 2); // a folder ends in a slash of its own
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
  const CLOTHS = ['#2f6353', '#1f6273', '#3f5793', '#70427c', '#56606f', '#62652b', '#93502a', '#8c3f6b', '#554a93', '#80601a', '#3d6b39'];

  // How a project's book looks: its cloth, the gilt on its spine and how tall it stands.
  function cover(id) {
    const h = hash(id);
    return { cloth: CLOTHS[(h >>> 11) % CLOTHS.length], gilt: (h >>> 8) % 4, tall: 0.84 + ((h >>> 3) % 9) * 0.02 };
  }

  // Counts run from none to thousands, so both measures below grow on a log scale.
  const towards = (n, many) => Math.min(1, Math.log1p(Math.max(0, n || 0)) / Math.log1p(many));

  // Thickness in px: the more unfinished TODOs, the thicker the book.
  const thickness = (todos) => Math.round(27 + 24 * towards(todos, 150));

  // How far the ribbon hangs out below its book in px, 0 when nothing is open.
  const ribbon = (changes) => (changes > 0 ? Math.round(18 + 18 * towards(changes, 200)) : 0);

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

  // The open project ----------------------------------------------------------
  const HALF_DONE = { merge: 'A merge', rebase: 'A rebase', 'cherry-pick': 'A cherry-pick', revert: 'A revert', bisect: 'A bisect', am: 'A git am' };

  // What there is to know about the branch besides its name, the most pressing first.
  function stateFacts(b) {
    const facts = [];
    const add = (text, kind = '') => facts.push({ text, kind });
    if (b.operation) add(`${HALF_DONE[b.operation] || `A ${b.operation}`} is half done`, 'alarm');
    if (b.changes.conflicted) add(plural(b.changes.conflicted, 'conflict'), 'alarm');
    // git's status tells all that follows, so without it there is nothing to say.
    if (unread(b, 'Open changes')) return facts;
    // "To push" is only right for the branch's own copy on the remote, not for, say, origin/main.
    const own = b.upstream && b.upstreamState === 'remote' && b.upstream.endsWith(`/${b.branch}`);
    if (b.ahead) add(own ? `${b.ahead} to push` : `${b.ahead} ahead of ${b.upstream}`, 'ahead');
    if (b.behind) add(own ? `${b.behind} to pull` : `${b.behind} behind ${b.upstream}`, 'behind');
    if (b.upstreamState === 'gone') add(`no ${b.upstream} on the remote, as last fetched`);
    else if (b.upstream && b.ahead === 0 && b.behind === 0) add(`level with ${b.upstream}`);
    else if (!b.detached && !b.upstream && b.commits.length) add(b.remote ? 'no upstream set' : 'only on this computer');
    if (b.stashes) add(plural(b.stashes, 'stash', 'stashes'));
    return facts;
  }

  function branchName(b) {
    if (b.branch) return b.branch;
    return unread(b, 'Open changes') ? 'Branch not known' : 'No branch checked out';
  }

  const STATUS = { M: 'Modified', A: 'Added', D: 'Deleted', R: 'Renamed', U: 'In conflict', '?': 'New, not added to git yet' };
  const statusName = (s) => STATUS[s] || 'Changed';

  // "+12" and "-3", with a real minus sign. Null counts are unknown, not zero.
  function delta({ added, removed }) {
    if (added === null || added === undefined) return [];
    const out = [];
    if (added) out.push({ text: `+${added}`, kind: 'plus' });
    if (removed) out.push({ text: `\u2212${removed}`, kind: 'minus' });
    return out;
  }

  // "feat(cart)!: add vouchers" -> its type, scope and the rest. Anything else is all subject.
  const TYPES = 'feat|fix|docs|test|tests|refactor|perf|style|build|ci|chore|revert|wip';
  const CONVENTIONAL = new RegExp(`^(${TYPES})(?:\\(([^()]+)\\))?(!)?:\\s+(\\S.*)$`, 'i');
  function splitSubject(subject) {
    const m = CONVENTIONAL.exec(subject);
    if (!m) return { type: '', scope: '', breaking: false, text: subject || 'No message' };
    return { type: m[1].toLowerCase(), scope: m[2] || '', breaking: Boolean(m[3]), text: m[4] };
  }

  // Lists ---------------------------------------------------------------------
  const TAGS = ['FIXME', 'BUG', 'TODO', 'TASK', 'HACK', 'XXX'];

  // The tags there are, with how many of each, most pressing first.
  function tagCounts(items) {
    const counts = new Map();
    for (const { tag } of items) counts.set(tag, (counts.get(tag) || 0) + 1);
    const rank = (t) => (TAGS.includes(t) ? TAGS.indexOf(t) : TAGS.length);
    return [...counts].map(([tag, count]) => ({ tag, count })).sort((a, b) => rank(a.tag) - rank(b.tag));
  }

  // Every word has to be somewhere in the texts, in any order.
  function matches(query, ...texts) {
    const all = texts.filter(Boolean).join('\n').toLowerCase();
    return String(query || '').toLowerCase().split(/\s+/).every((word) => all.includes(word));
  }

  // The first few of a long list. One or two more are shown rather than hidden behind a button.
  function firstFew(list, few, all) {
    return all || list.length <= few + 2 ? list : list.slice(0, few);
  }

  // What stands in for an empty list, or '' when there is something to list.
  function emptyText(kind, { total, shown, query, tag, unread }) {
    if (shown) return '';
    if (unread && !total) return 'These could not be read.';
    if (total && query) return `Nothing here matches \u201c${query}\u201d.`;
    if (total) return `No ${tag} left.`;
    return { changes: 'Nothing open. Everything is committed.', todos: 'No TODOs left in the code.', commits: 'No commits yet.' }[kind];
  }

  // A warning starts with the name of the part that failed. An empty list then means nothing.
  const unread = (b, part) => b.warnings.some((w) => w.startsWith(part));

  const allDone = (b) => b.commits.length > 0 && !b.changes.total && !b.todos.total && !b.operation && !b.warnings.length;

  // "4", or "500+" when the count stopped at a cap.
  const total = ({ total: n, capped }) => `${n}${capped ? '+' : ''}`;

  const view = { DAY, plural, age, shortPath, cleanError, todoText, splitPath,
    hash, CLOTHS, cover, thickness, ribbon, shelve, bookFacts, shelfLine,
    stateFacts, branchName, statusName, delta, splitSubject, tagCounts, matches, firstFew, emptyText, unread, allDone, total };
  if (typeof module !== 'undefined' && module.exports) module.exports = view;
  else root.view = view;
})(typeof window === 'undefined' ? globalThis : window);
