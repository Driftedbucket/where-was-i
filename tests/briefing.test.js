const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { base, git, makeRepo, write, commit, touch, ME, ANA } = require('./helpers/repos');
const { createGit } = require('../src/core/git');
const { readBriefing, idOf } = require('../src/core/briefing');

const DAY = 86_400_000;
const NOW = Date.now();
const set = (dir, key, value) => git(dir, ['config', key, value]);
const fails = (fn) => assert.throws(fn); // a git command that stops with a conflict

test('a project with everything in it', async () => {
  const remote = path.join(base, 'shop-remote.git');
  git(base, ['init', '-q', '--bare', remote]);
  const dir = makeRepo('shop');
  commit(dir, 'init', { 'README.md': '# Shop\n' }, { date: NOW - 9 * DAY, as: ANA });
  git(dir, ['remote', 'add', 'origin', remote]);
  git(dir, ['push', '-q', '-u', 'origin', 'main']);
  commit(dir, 'feat(cart): a cart', { 'src/cart/index.js': '1\n2\n3\n', 'src/cart/old name.js': 'a\nb\nc\nd\n', 'logo.png': '\0png' }, { date: NOW - 5 * DAY });
  write(dir, 'stashed.js');
  git(dir, ['add', '.']);
  git(dir, ['stash', '-q']);

  write(dir, 'src/cart/index.js', '1\n// TODO: tax\n3\n4\n');
  git(dir, ['mv', 'src/cart/old name.js', 'src/cart/new café.js']);
  write(dir, 'logo.png', '\0gnp');
  fs.rmSync(path.join(dir, 'README.md'));
  write(dir, 'notes/a b.txt', 'hi\n');
  const edited = NOW - DAY;
  for (const [i, file] of ['src/cart/index.js', 'src/cart/new café.js', 'logo.png', 'notes/a b.txt'].entries()) touch(dir, file, edited - i * 60_000);

  const b = await readBriefing(dir, { now: NOW });
  assert.deepEqual(b.warnings, []);
  assert.deepEqual([b.id, b.root, b.name, b.readAt], [idOf(dir), dir, 'shop', NOW]);
  assert.match(b.id, /^[0-9a-f]{12}$/);
  assert.ok(b.remote.endsWith('shop-remote.git'), b.remote);
  assert.deepEqual([b.branch, b.detached, b.upstream, b.upstreamState, b.ahead, b.behind, b.identity, b.stashes, b.operation],
    ['main', false, 'origin/main', 'remote', 1, 0, true, 1, null]);

  const [mine, anas] = b.commits;
  assert.equal(b.commits.length, 2);
  assert.match(mine.hash, /^[0-9a-f]{40}$/);
  assert.ok(mine.hash.startsWith(mine.short));
  assert.deepEqual({ ...mine, hash: 0, short: 0, date: 0 }, {
    hash: 0, short: 0, subject: 'feat(cart): a cart', author: 'Me', mine: true, date: 0, files: 3, added: 7, removed: 0, area: 'src/cart',
  });
  assert.equal(mine.date, Math.floor((NOW - 5 * DAY) / 1000) * 1000);
  assert.deepEqual([anas.author, anas.mine, anas.area], ['Ana', false, null]);

  const { files, ...counts } = b.changes;
  assert.deepEqual(counts, { staged: 1, unstaged: 3, untracked: 1, conflicted: 0, total: 5 });
  assert.deepEqual(files.map((f) => [f.path, f.status, f.staged, f.added, f.removed]), [
    ['src/cart/index.js', 'M', false, 2, 1],
    ['src/cart/new café.js', 'R', true, 0, 0],
    ['logo.png', 'M', false, null, null],
    ['notes/a b.txt', '?', false, null, null],
    ['README.md', 'D', false, 0, 1],
  ]);
  for (const f of files) assert.match(f.id, /^c[0-9a-f]{8}$/);
  assert.ok(Math.abs(files[0].modified - edited) < 2000);
  assert.equal(files[4].modified, null);
  assert.equal(b.lastTouched, files[0].modified);
  const { id } = b.todos.items[0];
  assert.deepEqual(b.todos, { total: 1, capped: false, items: [{ id, tag: 'TODO', text: 'tax', file: 'src/cart/index.js', line: 2, changed: true }] });
  assert.match(b.summary, /^You were last here .*Your last commit, .*was “A cart”, mostly in src\/cart\..*you last edited src\/cart\/index\.js\./);
});

test('a project without commits', async () => {
  const dir = makeRepo('fresh');
  const empty = await readBriefing(dir, { now: NOW });
  assert.deepEqual([empty.branch, empty.commits, empty.changes.total, empty.lastTouched, empty.warnings], ['main', [], 0, null, []]);
  write(dir, 'a.js', 'one\n');
  git(dir, ['add', '.']);
  write(dir, 'a.js', 'one\ntwo\n');
  const b = await readBriefing(dir, { now: NOW });
  assert.deepEqual(b.warnings, []);
  assert.deepEqual([b.changes.files[0].status, b.changes.files[0].staged, b.changes.files[0].added], ['A', true, 2]);
});

test('a folder that is no repo, or is gone, is an error', async () => {
  const plain = path.join(base, 'plain');
  fs.mkdirSync(plain);
  await assert.rejects(readBriefing(plain), /not a git repository/);
  await assert.rejects(readBriefing(path.join(base, 'gone')), /not there any more/);
  await assert.rejects(readBriefing(plain, { git: createGit({ bin: null }) }), /git is not installed/);
});

test('a detached HEAD, and no address to tell whose commits they are', async () => {
  const dir = makeRepo('loose');
  commit(dir, 'one');
  git(dir, ['checkout', '-q', '--detach']);
  const config = path.join(dir, '.git', 'config');
  fs.writeFileSync(config, fs.readFileSync(config, 'utf8').replace(/\[user\][^[]*/, ''));
  const b = await readBriefing(dir, { now: NOW });
  assert.deepEqual([b.branch, b.detached, b.commits[0].mine, b.identity, b.lastTouched], [null, true, false, false, null]);
});

test('a merge left half done, and the merge commit after it', async () => {
  const dir = makeRepo('merge');
  commit(dir, 'base', { 'a.js': 'a\n', 'b.js': 'b\n' }, { date: NOW - 3 * DAY });
  git(dir, ['checkout', '-q', '-b', 'side']);
  commit(dir, 'theirs', { 'a.js': 'side\n', 'c.js': 'c\n' }, { as: ANA, date: NOW - 2 * DAY });
  git(dir, ['checkout', '-q', 'main']);
  commit(dir, 'ours', { 'a.js': 'main\n' }, { date: NOW - DAY });
  fails(() => git(dir, ['merge', 'side']));
  const b = await readBriefing(dir, { now: NOW });
  assert.deepEqual([b.operation, b.changes.conflicted, b.changes.staged, b.changes.total], ['merge', 1, 1, 2]);
  const fight = b.changes.files.find((f) => f.path === 'a.js');
  assert.deepEqual([fight.status, fight.added, fight.removed], ['U', null, null]);
  assert.match(b.summary, /A merge is half done, with a\.js still in conflict\./);

  write(dir, 'a.js', 'both\n');
  git(dir, ['add', '.']);
  git(dir, ['commit', '-q', '-m', "Merge branch 'side'"]);
  const after = await readBriefing(dir, { now: NOW });
  const merge = after.commits.find((c) => c.subject.startsWith('Merge'));
  assert.equal(after.operation, null);
  assert.deepEqual([after.commits.length, merge.files, merge.area], [4, 0, null]);
  assert.equal(after.commits.find((c) => c.subject === 'theirs').files, 2);
});

test('a rebase left half done in a linked worktree, whose .git is a file', async () => {
  const dir = makeRepo('trunk');
  commit(dir, 'base', { 'a.js': 'a\n' });
  const linked = path.join(base, 'linked tree');
  git(dir, ['worktree', 'add', '-q', linked, '-b', 'side']);
  commit(linked, 'side', { 'a.js': 'side\n' });
  commit(dir, 'main', { 'a.js': 'main\n' });
  fails(() => git(linked, ['rebase', 'main']));
  const [half, whole] = await Promise.all([readBriefing(linked, { now: NOW }), readBriefing(dir, { now: NOW })]);
  assert.deepEqual([half.operation, half.detached, half.changes.conflicted], ['rebase', true, 1]);
  assert.equal(whole.operation, null);
});

test('a cherry-pick and a bisect', async () => {
  const dir = makeRepo('pick');
  commit(dir, 'base', { 'a.js': 'a\n' });
  commit(dir, 'next', { 'a.js': 'b\n' });
  git(dir, ['checkout', '-q', '-b', 'side', 'HEAD~1']);
  commit(dir, 'other', { 'a.js': 'c\n' });
  fails(() => git(dir, ['cherry-pick', 'main']));
  assert.equal((await readBriefing(dir)).operation, 'cherry-pick');
  git(dir, ['cherry-pick', '--abort']);
  // Solved and committed by hand, with one more to go.
  commit(dir, 'later', { 'z.js': 'z\n' });
  commit(dir, 'last', { 'y.js': 'y\n' });
  git(dir, ['switch', '-q', '-c', 'third', 'side']);
  fails(() => git(dir, ['cherry-pick', 'main', 'side']));
  write(dir, 'a.js', 'both\n');
  git(dir, ['commit', '-q', '-a', '-m', 'solved']);
  assert.equal(fs.existsSync(path.join(dir, '.git', 'CHERRY_PICK_HEAD')), false);
  assert.equal((await readBriefing(dir)).operation, 'cherry-pick');
  git(dir, ['cherry-pick', '--quit']);
  git(dir, ['bisect', 'start']);
  assert.equal((await readBriefing(dir)).operation, 'bisect');
});

test('the first commit of a shallow clone is not said to have written everything', async () => {
  const dir = makeRepo('deep');
  commit(dir, 'one', { 'src/a.js': 'a\n' });
  commit(dir, 'two', { 'src/b.js': 'b\n' });
  const clone = path.join(base, 'shallow');
  git(base, ['clone', '-q', '--depth=1', `file://${dir.replace(/\\/g, '/').replace(/^([^/])/, '/$1')}`, clone]);
  const b = await readBriefing(clone);
  assert.deepEqual(b.commits.map((c) => [c.subject, c.files, c.area]), [['two', 0, null]]);
});

test('patches that stopped half way', async () => {
  const dir = makeRepo('patches');
  commit(dir, 'base', { 'a.js': 'a\n' });
  write(dir, '.git/x.patch', 'From: Ana <ana@example.com>\nSubject: [PATCH] no fit\n\n---\ndiff --git a/a.js b/a.js\n--- a/a.js\n+++ b/a.js\n@@ -1 +1 @@\n-z\n+y\n');
  fails(() => git(dir, ['am', '.git/x.patch']));
  const b = await readBriefing(dir);
  assert.equal(b.operation, 'am');
});

test('an upstream that is lost, local, or of another name', async () => {
  const remote = path.join(base, 'up.git');
  git(base, ['init', '-q', '--bare', remote]);
  const dir = makeRepo('up');
  commit(dir, 'one', { 'a.js': 'x\n' });
  git(dir, ['remote', 'add', 'origin', remote]);
  const look = async () => {
    const b = await readBriefing(dir);
    return [b.upstream, b.upstreamState, b.ahead, b.behind, /pushed/.test(b.summary)];
  };
  assert.deepEqual(await look(), [null, null, null, null, false]);
  // As after cloning an empty remote: it is set up, and nothing was ever pushed.
  set(dir, 'branch.main.remote', 'origin');
  set(dir, 'branch.main.merge', 'refs/heads/main');
  assert.deepEqual(await look(), ['origin/main', 'gone', null, null, false]);
  git(dir, ['push', '-q', 'origin', 'main']);
  set(dir, 'status.aheadBehind', 'false');
  assert.deepEqual(await look(), ['origin/main', 'remote', 0, 0, true]);
  git(dir, ['switch', '-q', '-c', 'feat', '--track', 'main']);
  commit(dir, 'two');
  assert.deepEqual(await look(), ['main', 'local', 1, 0, false]);
});

test('a commit that was made again counts from when that was', async () => {
  const old = Math.floor((NOW - 90 * DAY) / 1000) * 1000;
  const at = Math.floor((NOW - 2 * DAY) / 1000) * 1000;
  const dir = makeRepo('again');
  git(dir, ['commit', '-q', '--allow-empty', '--date', new Date(old).toISOString(), '-m', 'rebased'], { date: at });
  // --date wins over the environment for the author, and leaves the commit date alone.
  const b = await readBriefing(dir);
  assert.deepEqual([b.commits[0].date, b.lastTouched], [old, at]);
  // Yours, but put in place by somebody else: that says nothing about where you were.
  const merged = makeRepo('merged');
  git(merged, ['-c', 'user.email=bot@example.com', 'commit', '-q', '--allow-empty', '--author', 'Me <me@example.com>', '--date', new Date(old).toISOString(), '-m', 'x']);
  assert.equal((await readBriefing(merged)).lastTouched, old);
});

test('files that are half staged, staged and gone, or no longer tracked', async () => {
  const dir = makeRepo('halves');
  commit(dir, 'one', { 'half.js': 'x\n', 'gone.js': 'x\n', 'kept.js': 'x\n' });
  write(dir, 'half.js', 'y\n');
  write(dir, 'gone.js', 'y\n');
  git(dir, ['add', '.']);
  write(dir, 'half.js', 'z\nz\n');
  fs.rmSync(path.join(dir, 'gone.js'));
  git(dir, ['rm', '-q', '--cached', 'kept.js']);
  const { files, ...counts } = (await readBriefing(dir)).changes;
  assert.deepEqual(counts, { staged: 3, unstaged: 2, untracked: 0, conflicted: 0, total: 3 });
  assert.deepEqual(files.map((f) => [f.path, f.status, f.staged, f.partly, f.modified === null]), [
    ['half.js', 'M', true, true, false], ['gone.js', 'D', true, true, true], ['kept.js', 'D', true, false, true],
  ]);
});

test('at most 20 commits and 200 files are listed, and all files are counted', async () => {
  const dir = makeRepo('long');
  const stream = Array.from({ length: 25 }, (_, i) => `commit refs/heads/main\ncommitter ${ME.name} <${ME.email}> ${1700000000 + i} +0000\ndata 2\nc${i % 10}\n`);
  execFileSync('git', ['fast-import', '--quiet'], { cwd: dir, input: stream.join('') });
  for (let i = 0; i < 230; i++) write(dir, `new/${i}.txt`, '');
  const b = await readBriefing(dir);
  assert.deepEqual([b.commits.length, b.changes.files.length, b.changes.total, b.changes.untracked], [20, 200, 230, 230]);
});

test('a part that fails is a warning, and the rest is still there', async () => {
  const dir = makeRepo('partly');
  commit(dir, 'one', { 'a.js': '// TODO: x\n' });
  const real = createGit();
  const without = (command) => ({ run: (cwd, args, o) => (args.includes(command) ? Promise.reject(new Error('git took too long')) : real.run(cwd, args, o)) });
  const noTodos = await readBriefing(dir, { git: without('grep') });
  assert.deepEqual(noTodos.warnings, ['TODOs could not be read: git took too long']);
  assert.equal(noTodos.commits.length, 1);
  const noStatus = await readBriefing(dir, { git: without('status') });
  assert.deepEqual(noStatus.warnings, ['Open changes could not be read: git took too long']);
  assert.doesNotMatch(noStatus.summary, /committed/);
  const noSizes = await readBriefing(dir, { git: without('--numstat') });
  assert.deepEqual(noSizes.warnings, ['Sizes of commits could not be read: git took too long']);
  assert.equal(noSizes.commits[0].subject, 'one');
});

test('reading stops when its signal fires', async () => {
  const dir = makeRepo('stopped');
  commit(dir, 'one');
  const stop = new AbortController();
  const reading = readBriefing(dir, { signal: stop.signal });
  stop.abort();
  await assert.rejects(reading, { name: 'AbortError' });
  await assert.rejects(readBriefing(dir, { signal: stop.signal }), { name: 'AbortError' });
});
