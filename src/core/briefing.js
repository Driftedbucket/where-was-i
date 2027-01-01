const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { createGit, isAbort } = require('./git');
const { refuseShares } = require('./guard');
const { parseStatus, parseNumstat, parseLog, parseScopedConfig, cleanRemote, LOG_FORMAT } = require('./parse');
const { findTodos, orderTodos } = require('./todos');
const { summarise, mostlyIn } = require('./summary');

const MAX_COMMITS = 20;
const MAX_FILES = 200;
const SIZES_MS = 5000; // how long the sizes of commits are worth waiting for
const MAX_STATS = 5000; // files asked for their edit time
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'; // git knows this one without having it

const hash8 = (text) => crypto.createHash('sha1').update(text).digest('hex').slice(0, 8);
const idOf = (root) => crypto.createHash('sha1').update(root).digest('hex').slice(0, 12);

// `git status` and `git diff` run a filter driver's clean or process command on files whose stat data
// changed. All drivers are switched off, your own too: git-lfs is set up in your config, but takes
// commands (lfs.extension.*) from the repo's, and it writes to .git.
const CONFIG_KEYS = '^(remote\\..*\\.url|user\\.email|author\\.email|branch\\..*\\.remote|filter\\..*\\.(clean|process))$';

function filterGuard(entries) {
  const drivers = new Set();
  for (const { key } of entries) {
    const m = /^filter\.([\s\S]*)\.(clean|process)$/.exec(key);
    if (m) drivers.add(m[1]);
  }
  // `-c` ends the key at the first `=`, so a driver with one in its name cannot be switched off.
  if ([...drivers].some((d) => d.includes('='))) throw new Error('the config names a filter that cannot be switched off');
  return [...drivers].flatMap((d) => ['-c', `filter.${d}.clean=`, '-c', `filter.${d}.process=`, '-c', `filter.${d}.required=false`]);
}

// origin, else whichever remote comes first.
function remoteOf(entries) {
  const urls = new Map(entries.filter((e) => /^remote\..*\.url$/.test(e.key)).map((e) => [e.key, e.value]));
  return cleanRemote(urls.get('remote.origin.url') ?? [...urls.values()][0]);
}

// The address your commits get here. The last entry wins, as in git.
function emailOf(entries) {
  const last = (key) => entries.findLast((e) => e.key === key)?.value.trim().toLowerCase();
  return last('author.email') || last('user.email') || null;
}

// Whether the upstream can have your commits at all. `.` is this repo: the branch tracks another
// local one. Without numbers there is no such branch, be it deleted or never pushed.
function upstreamStateOf({ branch, upstream, ahead }, entries) {
  if (!upstream) return null;
  if (ahead === null) return 'gone';
  const remote = entries.findLast((e) => e.key === `branch.${branch}.remote`)?.value;
  return remote === '.' ? 'local' : 'remote';
}

// When you last committed: a rebase, an amend or a cherry-pick keeps the old author date. A commit of
// yours that somebody else put in place, as GitHub does on a merge, tells only when you wrote it.
function lastCommitted(log, me) {
  const mine = (email) => me !== null && email.toLowerCase() === me;
  return log.map((c) => (mine(c.committer) ? c.committed : mine(c.email) ? c.date : 0)).reduce((a, b) => Math.max(a, b), 0) || null;
}

// Files git keeps while something is half done. A rebase comes first: it can have a cherry-pick or
// a merge of its own going on. In a linked worktree all of them are in its own git folder.
const OPERATIONS = [
  ['rebase-merge', 'rebase'], ['rebase-apply/rebasing', 'rebase'], ['MERGE_HEAD', 'merge'],
  ['rebase-apply/applying', 'am'], ['CHERRY_PICK_HEAD', 'cherry-pick'], ['REVERT_HEAD', 'revert'], ['BISECT_LOG', 'bisect'],
];

function operationIn(gitDir) {
  const [, operation] = OPERATIONS.find(([file]) => fs.existsSync(path.join(gitDir, file))) || [];
  return operation ?? sequenceIn(gitDir);
}

// Between two commits of a longer cherry-pick or revert only the list of what is left tells.
function sequenceIn(gitDir) {
  try {
    const [, step] = /^(pick|revert)\b/m.exec(fs.readFileSync(path.join(gitDir, 'sequencer', 'todo'), 'utf8')) || [];
    return { pick: 'cherry-pick', revert: 'revert' }[step] ?? null;
  } catch {
    return null;
  }
}

// The commits at which a shallow clone stops. Their parents are missing, so git shows each as if it
// had written the whole project.
function readShallow(file) {
  try {
    return new Set(fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean));
  } catch {
    return new Set();
  }
}

// The first thing asked of a folder: if this fails there is nothing to read at all.
async function readGitDir(git, root, signal) {
  const text = await git.run(root, ['rev-parse', '--absolute-git-dir', '--git-path', 'shallow'], { signal });
  const [gitDir, shallow] = text.split(/\r?\n/);
  return { operation: operationIn(gitDir), shallow: readShallow(path.resolve(root, shallow)) };
}

async function readCommits(git, root, { signal, warn }) {
  const log = (extra, options) => git.run(root, ['log', '-z', `--max-count=${MAX_COMMITS}`, '--encoding=UTF-8', '--no-show-signature',
    `--format=${LOG_FORMAT}`, ...extra, 'HEAD', '--'], { signal, ...options });
  try {
    return parseLog(await log(['--numstat', '-M', '--no-ext-diff', '--no-textconv'], { timeout: SIZES_MS }));
  } catch (err) {
    if (isAbort(err)) throw err;
    if (/does not have any commits yet|bad revision 'HEAD'/.test(err.message)) return [];
    // A partial clone may lack the old files that the numbers are counted from, and a commit that
    // brought in a whole framework takes long to count.
    const commits = parseLog(await log([]));
    warn('Sizes of commits', err);
    return commits;
  }
}

function toCommit({ files, email, ...commit }, { me, shallow }) {
  const known = shallow.has(commit.hash) ? [] : files;
  const sum = (key) => known.reduce((n, f) => n + (f[key] ?? 0), 0);
  return {
    hash: commit.hash, short: commit.short, subject: commit.subject,
    author: commit.author, mine: me !== null && email.toLowerCase() === me, date: commit.date,
    files: known.length, added: sum('added'), removed: sum('removed'),
    area: mostlyIn(known.map((f) => path.posix.dirname(f.path)).map((dir) => (dir === '.' ? null : dir))),
  };
}

// Submodules are looked at only as far as the commit they are on: git would read the dirt inside
// one by running git status there, under the submodule's own config, which the guard has not seen.
async function readStatus(git, root, guard, signal) {
  return parseStatus(await git.run(root, [...guard, 'status', '--porcelain=v2', '--branch', '--show-stash', '-z',
    '--ahead-behind', '--untracked-files=all', '--ignore-submodules=dirty', '--find-renames'], { signal }));
}

async function readSizes(git, root, guard, signal) {
  const diff = (against) => git.run(root, [...guard, 'diff', '--numstat', '-z', '-M', '--no-ext-diff', '--no-textconv', '--no-color',
    '--no-relative', '--ignore-submodules=dirty', against, '--'], { signal });
  try {
    return parseNumstat(await diff('HEAD'));
  } catch (err) {
    if (!/bad revision 'HEAD'|ambiguous argument 'HEAD'/.test(err.message)) throw err;
    return parseNumstat(await diff(EMPTY_TREE));
  }
}

async function editTime(root, file) {
  try {
    return Math.round((await fs.promises.lstat(path.join(root, file.path))).mtimeMs);
  } catch {
    return null;
  }
}

// The open changes, the one edited last first and deleted files at the end.
async function toChanges(root, { files, ...counts }, sizes) {
  // Tracked files come first in git's list, so they are the ones looked at in a flood of new ones.
  const dated = await Promise.all(files.map(async (file, i) => ({
    ...file, modified: i < MAX_STATS && file.status !== 'D' ? await editTime(root, file) : null,
  })));
  dated.sort((a, b) => (b.modified ?? 0) - (a.modified ?? 0) || (a.path < b.path ? -1 : 1));
  return {
    ...counts,
    total: files.length,
    files: dated.slice(0, MAX_FILES).map(({ path: file, status, staged, partly, modified }) => {
      // In a conflict git's own marks are in the file, and would be counted too.
      const size = status === 'U' ? null : sizes.get(file);
      return {
        id: `c${hash8(file)}`, path: file, status, staged, partly,
        added: size?.added ?? null, removed: size?.removed ?? null, modified,
      };
    }),
  };
}

// Everything the window shows about one project. Never changes the repo, never touches the network.
// Throws when git is missing or the folder is no repo; any smaller failure becomes a warning.
async function readBriefing(root, { now = Date.now(), signal, git = createGit() } = {}) {
  signal?.throwIfAborted();
  refuseShares(root);
  const warnings = [];
  const warn = (part, err) => warnings.push(`${part} could not be read: ${err.message}`);
  // Each part is caught on its own. The names are ones summary.js looks for.
  const part = (name, promise, fallback) => promise.catch((err) => {
    if (!isAbort(err) && name) warn(name, err);
    return fallback;
  });

  const config = git.run(root, ['config', '-z', '--show-scope', '--get-regexp', CONFIG_KEYS], { ok: [1], signal })
    .then(parseScopedConfig);
  // Nothing that could run a filter starts before the guard is known.
  const guard = config.then(filterGuard);
  const [place, entries, log, status, sizes, found] = await Promise.all([
    readGitDir(git, root, signal),
    part('The config', config, []),
    part('Commits', readCommits(git, root, { signal, warn }), []),
    part('Open changes', guard.then((g) => readStatus(git, root, g, signal)), parseStatus('')),
    // Without these the changes are only shown without numbers.
    part(null, guard.then((g) => readSizes(git, root, g, signal)), new Map()),
    part('TODOs', findTodos(git, root, { signal }), { found: [], capped: false }),
  ]);
  signal?.throwIfAborted();

  const me = emailOf(entries);
  const commits = log.map((commit) => toCommit(commit, { me, shallow: place.shallow }));
  const [changes, todos] = await Promise.all([
    toChanges(root, status.changes, sizes),
    orderTodos(root, found, new Set(status.changes.files.map((f) => f.path))),
  ]);
  signal?.throwIfAborted();

  const touched = [lastCommitted(log, me), changes.files[0]?.modified].filter((ms) => ms != null);
  const briefing = {
    id: idOf(root),
    root,
    name: path.basename(root) || root,
    remote: remoteOf(entries),
    branch: status.branch,
    detached: status.detached,
    upstream: status.upstream,
    upstreamState: upstreamStateOf(status, entries),
    ahead: status.ahead,
    behind: status.behind,
    identity: me !== null,
    stashes: status.stashes,
    operation: place.operation,
    commits,
    changes,
    todos,
    lastTouched: touched.length ? Math.max(...touched) : null,
    summary: '',
    warnings,
    readAt: now,
  };
  briefing.summary = summarise(briefing, { now });
  return briefing;
}

module.exports = { readBriefing, idOf, filterGuard };
