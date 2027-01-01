const fs = require('fs');
const os = require('os');
const path = require('path');

// On Windows, only looking at a path like //host/share makes the computer sign in to that host, and
// hands it your user name and a hash of your password. A repo can hold such paths in places git
// follows without being asked. So before git is started, those places are read here as plain text,
// and a repo that names a share is refused. Nothing here may touch a path before it is known to be
// local, which is why links are resolved by hand.

// Two separators in any mix, \\?\UNC\ and \??\UNC\ included, also behind `:(optional)` or `file:`.
const SHARE = /^(?::\([^)]*\))?(?:file:)?(?:[\\/]{2}|[\\/]\?\?[\\/])/i;

// '//host/share' in one spelling, or null for a local path.
function shareOf(target) {
  if (!SHARE.test(target)) return null;
  const plain = target.replace(/^:\([^)]*\)/, '').replace(/^file:/i, '').replace(/\\/g, '/')
    .replace(/^\/(?:\/[?.]|\?\?)\/unc\//i, '//');
  const [host = '', share = ''] = plain.replace(/^\/+/, '').split('/');
  return `//${host}/${share}`.toLowerCase();
}

class ShareError extends Error {}

// A project that is on a share itself may name that share, and no other.
function createCheck(root) {
  const home = shareOf(root);
  return (target) => {
    const share = shareOf(target);
    if (share !== null && share !== home) {
      throw new ShareError(`${path.basename(root) || root} points at a network share (${share.slice(0, 80)}), so it was not opened.`);
    }
    return target;
  };
}

const attempt = (fn) => {
  try {
    return fn();
  } catch (err) {
    if (err instanceof ShareError) throw err;
    return null; // missing or unreadable: git will find the same
  }
};

// The real place of a path. Every link on the way is read and checked before it is followed.
function follow(target, check) {
  let left = 40;
  let full = path.resolve(check(target));
  for (;;) {
    const { root } = path.parse(full);
    const parts = full.slice(root.length).split(path.sep).filter(Boolean);
    let at = root;
    let next = null;
    for (const [i, name] of parts.entries()) {
      at = path.join(at, name);
      const link = attempt(() => fs.lstatSync(at).isSymbolicLink()) && attempt(() => fs.readlinkSync(at));
      if (!link) continue;
      // A junction is read as \\?\C:\... or, for a mounted disk, \\?\Volume{...}; both are local.
      if (/^\\\\\?\\volume\{/i.test(link)) continue;
      const to = check(link.replace(/^\\\\\?\\(?=[a-z]:)/i, ''));
      next = path.join(path.resolve(path.dirname(at), to), ...parts.slice(i + 1));
      break;
    }
    if (next === null || left-- === 0) return full;
    full = next;
  }
}

const readText = (file, check) => attempt(() => fs.readFileSync(follow(file, check), 'utf8'));

// Git's config syntax, as far as needed to see every value the way git does: quotes, escapes,
// comments and lines that go on. Yields { section, key, value }, names in lower case.
function* configEntries(text) {
  const match = (pattern, from) => {
    pattern.lastIndex = from;
    return pattern.exec(text);
  };
  let at = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  let section = '';
  const skipLine = () => {
    while (at < text.length && text[at] !== '\n') at++;
  };
  while (at < text.length) {
    const c = text[at];
    if (/\s/.test(c)) at++;
    else if (c === '#' || c === ';') skipLine();
    else if (c === '[') {
      const m = match(/\[([^\]\s"]*)\s*(?:"(?:\\.|[^"\\])*")?\s*\]?/y, at);
      section = m[1].toLowerCase();
      at += m[0].length;
    } else {
      const name = match(/[^=\s]*/y, at)[0];
      at += name.length;
      while (text[at] === ' ' || text[at] === '\t') at++;
      let value = '';
      if (text[at] === '=') {
        at++;
        let quoted = false;
        for (; at < text.length; at++) {
          const v = text[at];
          if (v === '\n') break;
          if (v === '\\') {
            at++;
            if (text[at] === '\r' && text[at + 1] === '\n') at++;
            if (text[at] !== '\n') value += { n: '\n', t: '\t', b: '\b' }[text[at]] ?? text[at] ?? '';
          } else if (v === '"') quoted = !quoted;
          else if (!quoted && (v === '#' || v === ';')) {
            skipLine();
            break;
          } else if (quoted || value || !/\s/.test(v)) value += v;
        }
      } else if (!name) skipLine();
      yield { section, key: name.toLowerCase(), value: value.trimEnd() };
    }
  }
}

// Addresses that only fetch, push and the like use. A share is fine there: nothing here goes to it.
// Any other value may be a path that git opens, in this version or the next.
const UNUSED = /^(remote|url|branch|submodule|lfs|alias|credential|http|user|gui|safe|difftool|mergetool)(\.|$)/;

function checkConfig(file, check, seen = new Set()) {
  const real = attempt(() => follow(file, check));
  if (!real || seen.has(real)) return;
  seen.add(real);
  const text = readText(real, check);
  if (text === null) return;
  for (const { section, key, value } of configEntries(text)) {
    if (UNUSED.test(section)) continue;
    check(value);
    // extensions.* can hold an address with a path inside, such as reftable://...
    if (/^extensions/.test(section)) check(value.replace(/^[a-z]+:(?=[\\/]{2})/i, ''));
    if (key === 'path' && /^include(if)?(\.|$)/.test(section) && value) {
      const name = value.replace(/^:\(optional\)/, '');
      const target = /^~[\\/]/.test(name) ? path.join(os.homedir(), name.slice(2)) : path.resolve(path.dirname(real), name);
      checkConfig(target, check, seen);
    }
  }
}

// A line in quotes is written as in C: "\057/host" is //host.
const unquote = (line) => (line.startsWith('"')
  ? line.slice(1).replace(/"\s*$/, '').replace(/\\([0-7]{1,3}|.)/g, (_, c) => (/^[0-7]/.test(c) ? String.fromCharCode(parseInt(c, 8)) : c))
  : line);

// Other object folders this one borrows from, and those that they borrow from.
function checkObjects(dir, check, seen = new Set()) {
  const real = attempt(() => follow(dir, check));
  if (!real || seen.has(real)) return;
  seen.add(real);
  const list = readText(path.join(real, 'info', 'alternates'), check);
  for (const raw of (list || '').split('\n')) {
    const line = raw.replace(/\r$/, '');
    if (!line || line.startsWith('#')) continue;
    // git may take the line as it is or without its quotes, depending on its version.
    check(line);
    checkObjects(path.resolve(real, check(unquote(line))), check, seen);
  }
}

// No link inside a git folder may lead to a share, wherever it is: an object can be one too.
function checkLinks(dir, check) {
  for (const entry of attempt(() => fs.readdirSync(dir, { withFileTypes: true })) || []) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) follow(full, check);
    else if (entry.isDirectory()) checkLinks(full, check);
  }
}

// Throws an Error with a message for the window when the repo at `root` would take git to a network
// share other than the one it is on. Does nothing when there is no repo.
function refuseShares(root) {
  const check = createCheck(root);
  const dotGit = follow(path.join(root, '.git'), check);
  const stat = attempt(() => fs.lstatSync(dotGit));
  if (!stat) return;
  let gitDir = dotGit;
  if (!stat.isDirectory()) {
    const target = /^gitdir:\s*(.*?)[\r\n]*$/s.exec(readText(dotGit, check) || '')?.[1];
    if (!target) return;
    gitDir = follow(path.resolve(path.dirname(dotGit), check(target)), check);
  }
  const shared = readText(path.join(gitDir, 'commondir'), check)?.replace(/[\r\n]+$/, '');
  const common = shared ? follow(path.resolve(gitDir, check(shared)), check) : gitDir;
  // What git does not take for a repo it does not read either, and it may be a whole disk.
  const has = (dir, name) => attempt(() => fs.lstatSync(path.join(dir, name))) !== null;
  if (!has(gitDir, 'HEAD') || !has(common, 'objects') || !has(common, 'refs')) return;
  for (const dir of new Set([gitDir, common])) {
    checkLinks(dir, check);
    checkConfig(path.join(dir, 'config'), check);
    checkConfig(path.join(dir, 'config.worktree'), check);
  }
  checkObjects(path.join(common, 'objects'), check);
}

module.exports = { refuseShares, shareOf, configEntries };
