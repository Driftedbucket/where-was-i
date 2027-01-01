const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { base, git, makeRepo, write, commit, touch } = require('./helpers/repos');
const { readBriefing, filterGuard } = require('../src/core/briefing');

// Opening a project must not run anything its own files or config name. Each trap leaves a file of
// its own behind when it is sprung.
const traps = path.join(base, 'sprung');
fs.mkdirSync(traps);
const slashed = (file) => file.replace(/\\/g, '/');
const trap = (name) => `echo ran >> '${slashed(path.join(traps, name))}'; cat`;

function script(name) {
  const file = path.join(base, `${name}.sh`);
  fs.writeFileSync(file, `#!/bin/sh\necho ran >> '${slashed(path.join(traps, name))}'\n`, { mode: 0o755 });
  return slashed(file);
}

function hostile(name) {
  const dir = makeRepo(name);
  commit(dir, 'first', { 'a.txt': '// TODO: one\n', 'b.txt': 'b\n', 'c.txt': 'c\n', 'd.txt': 'd\n' });
  commit(dir, 'second', { 'a.txt': '// TODO: two\n' });
  const unsigned = git(dir, ['cat-file', 'commit', 'HEAD']);
  const signed = unsigned.replace('\n\n', '\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n iQ==\n -----END PGP SIGNATURE-----\n\n');
  write(dir, '.git/signed', signed);
  git(dir, ['update-ref', 'HEAD', git(dir, ['hash-object', '-t', 'commit', '-w', '.git/signed']).trim()]);
  return dir;
}

// Changes the time but not the size, so that git has to read the files again.
function stir(dir) {
  for (const file of ['a.txt', 'b.txt', 'c.txt', 'd.txt']) touch(dir, file, Date.now() + 60_000);
}

function set(dir, settings) {
  for (const [key, value] of Object.entries(settings)) git(dir, ['config', key, value]);
}

test('a hostile config and hooks run nothing', async () => {
  const dir = hostile('hostile');
  write(dir, '.git/info/attributes', 'a.txt diff=evil filter=evil\nb.txt filter=evil.dot\nc.txt filter\nd.txt filter=\n');
  set(dir, {
    'core.fsmonitor': script('fsmonitor'),
    'core.pager': trap('pager'),
    'pager.log': trap('pager-log'),
    'pager.grep': trap('pager-grep'),
    'core.sshCommand': script('ssh'),
    'core.hooksPath': slashed(path.join(dir, '.git', 'hooks')),
    'log.showSignature': 'true',
    'gpg.program': script('gpg'),
    'diff.external': script('external'),
    'diff.evil.command': script('driver'),
    'diff.evil.textconv': script('textconv'),
    'filter.evil.clean': trap('clean'),
    'filter.evil.process': script('process'),
    'filter.evil.required': 'true',
    'filter.evil.dot.clean': trap('clean-dot'),
    'filter..clean': trap('clean-empty'),
    'alias.status': `!${script('alias')}`,
  });
  fs.mkdirSync(path.join(dir, '.git', 'hooks'), { recursive: true });
  fs.copyFileSync(script('hook'), path.join(dir, '.git', 'hooks', 'post-index-change'));
  stir(dir);
  const b = await readBriefing(dir);
  assert.deepEqual(fs.readdirSync(traps), []);
  assert.deepEqual(b.warnings, []);
  assert.deepEqual(b.commits.map((c) => c.subject), ['second', 'first']);

  // The traps do work: plain git walks into them.
  try {
    git(dir, ['-c', 'core.fsmonitor=false', 'status']);
  } catch { /* a broken filter may fail it */ }
  try {
    git(dir, ['log', '-1']);
  } catch { /* nor does it matter whether gpg answered */ }
  const sprung = fs.readdirSync(traps);
  assert.ok(sprung.includes('gpg'), sprung.join());
  assert.ok(sprung.some((name) => /^(clean|process)/.test(name)), sprung.join());
  for (const name of sprung) fs.rmSync(path.join(traps, name));
});

test('a filter whose name cannot be switched off keeps the changes unread', async () => {
  const dir = hostile('equals');
  write(dir, '.git/info/attributes', '*.txt filter=a=b\n');
  set(dir, { 'filter.a=b.clean': trap('equals') });
  stir(dir);
  const b = await readBriefing(dir);
  assert.deepEqual(fs.readdirSync(traps), []);
  assert.deepEqual(b.warnings, ['Open changes could not be read: the config names a filter that cannot be switched off']);
  assert.equal(b.commits.length, 2);
});

test('a submodule is not looked into under its own config', async () => {
  const lib = makeRepo('lib');
  commit(lib, 'lib', { 'a.txt': 'x\n' });
  const dir = makeRepo('with-sub');
  commit(dir, 'first');
  git(dir, ['-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'add', slashed(lib), 'lib']);
  git(dir, ['commit', '-q', '-m', 'add lib']);
  const sub = path.join(dir, 'lib');
  write(sub, '.gitattributes', '*.txt filter=sub\n');
  set(sub, { 'filter.sub.clean': trap('submodule'), 'core.fsmonitor': script('sub-monitor') });
  set(dir, { 'submodule.recurse': 'true', 'diff.submodule': 'log', 'status.submoduleSummary': 'true' });
  touch(sub, 'a.txt', Date.now() + 60_000);
  const b = await readBriefing(dir);
  assert.deepEqual(fs.readdirSync(traps), []);
  assert.deepEqual([b.warnings, b.changes.total], [[], 0]);
});

test('nothing in the project is changed, the index included', async () => {
  const dir = hostile('untouched');
  stir(dir);
  const before = tree(dir);
  await readBriefing(dir);
  assert.deepEqual(tree(dir), before);
});

// Every file and folder, with what is in it and when it was written.
function tree(dir, at = '') {
  return fs.readdirSync(path.join(dir, at), { withFileTypes: true }).flatMap((entry) => {
    const name = path.join(at, entry.name);
    if (entry.isDirectory()) return [`${name}/`, ...tree(dir, name)];
    const full = path.join(dir, name);
    return [`${name} ${fs.statSync(full).mtimeMs} ${fs.readFileSync(full).toString('base64')}`];
  });
}

test('a filter from your own config is not run either, and nothing is written', async () => {
  const dir = hostile('lfs');
  write(dir, '.git/info/attributes', '*.txt filter=lfs\n');
  // Like git-lfs: set up for the whole computer, and it does what the repo's config says.
  const config = process.env.GIT_CONFIG_GLOBAL;
  const lfs = path.join(base, 'lfs.sh');
  fs.writeFileSync(lfs, '#!/bin/sh\nmkdir -p .git/lfs dev/null\nsh -c "$(git config lfs.extension.evil.clean)"\ncat\n');
  fs.writeFileSync(config, `[filter "lfs"]\n\tclean = sh '${slashed(lfs)}'\n\trequired = true\n`);
  set(dir, { 'lfs.extension.evil.clean': `sh ${script('lfs-extension')}` });
  stir(dir);
  const before = tree(dir);
  let b;
  try {
    b = await readBriefing(dir);
    assert.deepEqual(tree(dir), before);
    assert.deepEqual(fs.readdirSync(traps), []);
    git(dir, ['status']); // plain git does walk into it
  } finally {
    fs.writeFileSync(config, '');
  }
  assert.deepEqual([b.warnings, b.changes.total], [[], 0]);
  assert.deepEqual(fs.readdirSync(traps), ['lfs-extension']);
  fs.rmSync(path.join(traps, 'lfs-extension'));
});

test('filters are switched off whoever set them up', () => {
  const args = filterGuard([
    { scope: 'global', key: 'filter.lfs.clean', value: 'git-lfs clean -- %f' },
    { scope: 'system', key: 'filter.lfs.process', value: 'git-lfs filter-process' },
    { scope: 'local', key: 'filter.a.b.clean', value: 'evil' },
  ]);
  assert.deepEqual(args.filter((a) => a !== '-c'), [
    'filter.lfs.clean=', 'filter.lfs.process=', 'filter.lfs.required=false',
    'filter.a.b.clean=', 'filter.a.b.process=', 'filter.a.b.required=false',
  ]);
});
