const { redact } = require('./git');

// Pure parsers for git's machine-readable output. Each takes the text a git command printed.

// The status letter shown for a file: M A D R U ?. Copies count as added, type changes as modified.
// A file that is gone from the disk is a deleted one, whatever was staged of it before.
function letterOf(xy) {
  if (xy[1] === 'D') return 'D';
  const code = xy[0] !== '.' ? xy[0] : xy[1];
  if (code === 'C') return 'A';
  if (code === 'T') return 'M';
  return code;
}

// `git status --porcelain=v2 --branch --show-stash -z`. Records end in NUL; a rename is followed
// by a second record holding the old path. Paths can hold spaces, so fields are split by count.
function parseStatus(text) {
  const result = {
    oid: null, branch: null, detached: false, upstream: null, ahead: null, behind: null, stashes: 0,
    changes: { staged: 0, unstaged: 0, untracked: 0, conflicted: 0, files: [] },
  };
  const { changes } = result;
  const seen = new Set();
  const add = (path, status, { staged = false, partly = false } = {}) => {
    seen.add(path);
    changes.files.push({ path, status, staged, partly });
  };
  const records = text.split('\0');
  for (let i = 0; i < records.length; i++) {
    const record = records[i];
    if (record.startsWith('# ')) {
      const [key, ...rest] = record.slice(2).split(' ');
      const value = rest.join(' ');
      if (key === 'branch.oid') result.oid = value === '(initial)' ? null : value;
      else if (key === 'branch.head') {
        result.detached = value === '(detached)';
        result.branch = result.detached ? null : value;
      } else if (key === 'branch.upstream') result.upstream = value;
      else if (key === 'branch.ab') {
        const m = value.match(/^\+(\d+) -(\d+)$/);
        // Without this line there is no such upstream, which is not the same as being level with it.
        if (m) [result.ahead, result.behind] = [Number(m[1]), Number(m[2])];
      } else if (key === 'stash') result.stashes = Number(value) || 0;
    } else if (record[0] === '1' || record[0] === '2') {
      const fields = record.split(' ');
      const xy = fields[1];
      if (xy[0] !== '.') changes.staged++;
      if (xy[1] !== '.') changes.unstaged++;
      add(fields.slice(record[0] === '1' ? 8 : 9).join(' '), letterOf(xy), { staged: xy[0] !== '.', partly: !xy.includes('.') });
      if (record[0] === '2') i++; // skip the original path
    } else if (record[0] === 'u') {
      changes.conflicted++;
      add(record.split(' ').slice(10).join(' '), 'U');
    } else if (record[0] === '?') {
      // After `git rm --cached` git lists a file twice: removed, and new. It is one file.
      if (seen.has(record.slice(2))) continue;
      changes.untracked++;
      add(record.slice(2), '?');
    }
  }
  return result;
}

// One `--numstat -z` entry: added, removed, path. Binary files have dashes for numbers. A rename
// has an empty path there, and the old and the new one follow as records of their own.
const NUMSTAT = /^\n?(\d+|-)\t(\d+|-)\t([\s\S]*)$/;

function readNumstat(records, at) {
  const m = NUMSTAT.exec(records[at] ?? '');
  if (!m) return null;
  const count = (n) => (n === '-' ? null : Number(n));
  const renamed = m[3] === '';
  return {
    file: { path: renamed ? records[at + 2] : m[3], added: count(m[1]), removed: count(m[2]) },
    next: at + (renamed ? 3 : 1),
  };
}

// `git diff --numstat -z` -> Map of path -> { added, removed }.
function parseNumstat(text) {
  const stats = new Map();
  const records = text.split('\0');
  for (let at = 0; at < records.length;) {
    const entry = readNumstat(records, at);
    if (entry && !stats.has(entry.file.path)) stats.set(entry.file.path, entry.file);
    at = entry ? entry.next : at + 1;
  }
  return stats;
}

// `git log -z --numstat --format=LOG_FORMAT`. The mark starts each commit. Merges come without
// numbers: what they brought in was done in the commits they merge.
const MARK = '\x01';
const LOG_FORMAT = ['%x01', '%H', '%h', '%at', '%ct', '%ae', '%ce', '%an', '%s', ''].join('%x00');

function parseLog(text) {
  const commits = [];
  const records = text.split('\0');
  for (let at = 0; at < records.length;) {
    if (records[at] === MARK && at + 8 < records.length) {
      const [hash, short, date, committed, email, committer, author, subject] = records.slice(at + 1, at + 9);
      commits.push({
        hash, short, date: Number(date) * 1000, committed: Number(committed) * 1000, email, committer, author, subject, files: [],
      });
      at += 9;
      continue;
    }
    const entry = commits.length ? readNumstat(records, at) : null;
    if (entry) commits[commits.length - 1].files.push(entry.file);
    at = entry ? entry.next : at + 1;
  }
  return commits;
}

// `git config -z --show-scope --get-regexp`: scope, NUL, then the key, a newline, the value, NUL.
// In file order, so a later entry for the same key wins, as in git. A key without a value has no newline.
function parseScopedConfig(text) {
  const entries = [];
  const parts = text.split('\0');
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const at = parts[i + 1].indexOf('\n');
    const key = at < 0 ? parts[i + 1] : parts[i + 1].slice(0, at);
    entries.push({ scope: parts[i], key, value: at < 0 ? '' : parts[i + 1].slice(at + 1) });
  }
  return entries;
}

// A remote URL fit to show on screen: no scheme, user, password, token, query or `.git`.
// `https://me:ghp_x@github.com/me/shop.git` and `git@github.com:me/shop.git` both become
// `github.com/me/shop`. Local paths stay as they are.
function cleanRemote(url) {
  // `gcrypt::https://...` names a program of git's that talks to the address behind it.
  const given = (url || '').trim();
  let text = given.replace(/^(?:[a-z0-9+.-]+::)+/i, '');
  if (!text || (text !== given && /\s/.test(text))) return null; // ext:: is followed by a command
  const scheme = /^([a-z][a-z0-9+.-]*):\/\/(.*)$/i.exec(text);
  // scp-like `user@host:path`; `C:/x` and `C:\x` are Windows paths, not hosts.
  const scp = !scheme && /^(?:[^@/\\\s]+@)?([^:/\\\s]{2,}):(.+)$/.exec(text);
  if (scheme) {
    const [, name, full] = scheme;
    if (name.toLowerCase() === 'file') return full.replace(/^\/([a-z]:)/i, '$1');
    // Cut at the last @ anywhere: a token with an unescaped / in it must not leak its tail.
    const rest = full.slice(full.lastIndexOf('@') + 1);
    const slash = rest.indexOf('/');
    const authority = slash < 0 ? rest : rest.slice(0, slash);
    const host = authority.replace(/:(22|80|443)$/, '');
    text = host + (slash < 0 ? '' : rest.slice(slash));
  } else if (scp) {
    text = `${scp[1]}/${scp[2].replace(/^\/+/, '')}`;
  } else {
    return redact(text);
  }
  return text.replace(/[?#].*$/, '').replace(/\/+$/, '').replace(/\.git$/, '') || null;
}

// `git grep -z -n`: path, NUL, line number, NUL, the line, newline. A path can hold a newline.
function parseGrep(text) {
  const hits = [];
  for (const [, file, line, content] of text.matchAll(/([^\0]+)\0(\d+)\0([^\n]*)\n/g)) {
    hits.push({ file, line: Number(line), text: content.replace(/\r$/, '') });
  }
  return hits;
}

module.exports = { parseStatus, parseNumstat, parseLog, parseScopedConfig, cleanRemote, parseGrep, LOG_FORMAT };
