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

  const view = { DAY, plural, age, shortPath, cleanError, splitPath };
  if (typeof module !== 'undefined' && module.exports) module.exports = view;
  else root.view = view;
})(typeof window === 'undefined' ? globalThis : window);
