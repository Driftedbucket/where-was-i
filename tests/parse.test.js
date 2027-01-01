const test = require('node:test');
const assert = require('node:assert');
const { parseStatus, parseNumstat, parseLog, parseScopedConfig, cleanRemote, parseGrep } = require('../src/core/parse');

const Z = '\0';
const H = 'a'.repeat(40);

test('status: branch, upstream, counts and stashes', () => {
  const r = parseStatus([`# branch.oid ${H}`, '# branch.head feat/cart', '# branch.upstream origin/feat/cart',
    '# branch.ab +2 -1', '# stash 3', ''].join(Z));
  assert.deepEqual([r.oid, r.branch, r.detached, r.upstream, r.ahead, r.behind, r.stashes],
    [H, 'feat/cart', false, 'origin/feat/cart', 2, 1, 3]);
});

test('status: no commits yet, and a detached HEAD', () => {
  const fresh = parseStatus(['# branch.oid (initial)', '# branch.head main', ''].join(Z));
  assert.deepEqual([fresh.oid, fresh.branch, fresh.ahead, fresh.behind], [null, 'main', null, null]);
  const loose = parseStatus([`# branch.oid ${H}`, '# branch.head (detached)', ''].join(Z));
  assert.deepEqual([loose.branch, loose.detached], [null, true]);
});

test('status: every kind of change, with spaces, newlines and unicode in paths', () => {
  const one = (xy, path) => `1 ${xy} N... 100644 100644 100644 ${H} ${H} ${path}`;
  const r = parseStatus([
    one('M.', 'a b.js'), one('.M', 'two\nlines.js'), one('MM', 'both.js'), one('.D', 'gone.js'), one('.T', 'link'), one('MD', 'staged then gone.js'), one('D.', 'kept.js'),
    `2 R. N... 100644 100644 100644 ${H} ${H} R100 new name.js`, 'old name.js',
    `u UU N... 100644 100644 100644 100644 ${H} ${H} ${H} fight me.js`,
    '? café/menü.txt', '? kept.js', '',
  ].join(Z));
  assert.deepEqual(r.changes.files, [
    { path: 'a b.js', status: 'M', staged: true, partly: false },
    { path: 'two\nlines.js', status: 'M', staged: false, partly: false },
    { path: 'both.js', status: 'M', staged: true, partly: true },
    { path: 'gone.js', status: 'D', staged: false, partly: false },
    { path: 'link', status: 'M', staged: false, partly: false },
    { path: 'staged then gone.js', status: 'D', staged: true, partly: true },
    { path: 'kept.js', status: 'D', staged: true, partly: false },
    { path: 'new name.js', status: 'R', staged: true, partly: false },
    { path: 'fight me.js', status: 'U', staged: false, partly: false },
    { path: 'café/menü.txt', status: '?', staged: false, partly: false },
  ]);
  const { staged, unstaged, untracked, conflicted } = r.changes;
  assert.deepEqual([staged, unstaged, untracked, conflicted], [5, 5, 1, 1]);
});

test('numstat: numbers, binary files and renames', () => {
  const stats = parseNumstat(['12\t3\ta b.js', '-\t-\tlogo.png', '1\t0\t', 'old.js', 'new.js', ''].join(Z));
  assert.deepEqual([...stats.values()], [
    { path: 'a b.js', added: 12, removed: 3 },
    { path: 'logo.png', added: null, removed: null },
    { path: 'new.js', added: 1, removed: 0 },
  ]);
  assert.equal(parseNumstat('').size, 0);
});

test('log: a commit, a merge and an empty commit, each with its own files', () => {
  const head = (n, subject) => ['\x01', H, `aaaa${n}`, `170000000${n}`, `180000000${n}`, 'me@x.y', 'ana@x.y', 'Me', subject, ''].join(Z);
  const commits = parseLog(
    `${head(3, 'merge')}${Z}${head(2, '')}${Z}${head(1, 'feat: cart')}${Z}\n2\t1\tsrc/cart.js${Z}0\t0\t${Z}a.js${Z}b.js${Z}`);
  assert.deepEqual(commits.map((c) => [c.short, c.subject, c.files.map((f) => f.path)]),
    [['aaaa3', 'merge', []], ['aaaa2', '', []], ['aaaa1', 'feat: cart', ['src/cart.js', 'b.js']]]);
  assert.deepEqual([commits[2].date, commits[2].committed], [1700000001000, 1800000001000]);
  assert.deepEqual([commits[2].email, commits[2].committer], ['me@x.y', 'ana@x.y']);
  assert.deepEqual(parseLog(''), []);
});

test('config: scopes, values with newlines and keys without a value', () => {
  assert.deepEqual(parseScopedConfig(`global${Z}user.email\nme@x.y${Z}local${Z}filter.x.clean\na\nb${Z}local${Z}filter.y.clean${Z}`), [
    { scope: 'global', key: 'user.email', value: 'me@x.y' },
    { scope: 'local', key: 'filter.x.clean', value: 'a\nb' },
    { scope: 'local', key: 'filter.y.clean', value: '' },
  ]);
});

test('remotes lose their scheme, user and token', () => {
  const cases = {
    'https://me:ghp_x@github.com/me/shop.git': 'github.com/me/shop',
    'git@github.com:me/shop.git': 'github.com/me/shop',
    'ssh://git@host.example:2222/me/shop': 'host.example:2222/me/shop',
    'https://me:tok/en@github.com/me/shop?x=1': 'github.com/me/shop',
    'C:\\code\\shop.git': 'C:\\code\\shop.git',
    'gcrypt::https://me:ghp_x@github.com/me/shop': 'github.com/me/shop',
    'a::b::ssh://me:x@host/shop.git': 'host/shop',
    'codecommit::eu-west-1://profile@shop': 'shop',
    'ext::ssh -i key me@host %S shop': null,
    '': null,
  };
  for (const [url, expected] of Object.entries(cases)) assert.equal(cleanRemote(url), expected, url);
});

test('grep: path, line number and text', () => {
  assert.deepEqual(parseGrep(`a b.js${Z}12${Z}// TODO: x\r\nc\nd.js${Z}3${Z}# 5${Z}6\n`), [
    { file: 'a b.js', line: 12, text: '// TODO: x' },
    { file: 'c\nd.js', line: 3, text: '# 5\0' + '6' },
  ]);
});
