const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { base, git, makeRepo, commit } = require('./helpers/repos');
const { refuseShares, shareOf, configEntries } = require('../src/core/guard');
const { locate } = require('../src/core/locate');
const { readBriefing } = require('../src/core/briefing');

const SHARE = '//127.0.0.1/evil';
const REFUSED = /points at a network share \(\/\/127\.0\.0\.1\/evil\), so it was not opened\.$/;

test('a share is known in every spelling', () => {
  for (const target of ['//Host/Share/x', '\\\\host\\share', '/\\host/share', '\\\\?\\UNC\\host\\share\\x', '\\??\\UNC\\host\\share',
    '//./unc/host/share', ':(optional)//host/share', 'file://host/share/x']) assert.equal(shareOf(target), '//host/share', target);
  for (const target of ['C:\\code', 'C://code', '/home/me', '../x', 'https://host/share', '~//x', '']) assert.equal(shareOf(target), null, target);
});

test('config is read the way git reads it', () => {
  const text = '\ufeff# [include]\n[Include] path = a ; no\n[includeIf "gitdir:x\\"]"]\n\tPATH = "b # c" d\\\n e\r\n[core]\n  bare\n excludesFile="\\\\\\\\h\\\\s"\n';
  assert.deepEqual([...configEntries(text)].map((e) => [e.section, e.key, e.value]), [
    ['include', 'path', 'a'], ['includeif', 'path', 'b # c d e'], ['core', 'bare', ''], ['core', 'excludesfile', '\\\\h\\s'],
  ]);
});

// One way to lead git to a share each. None of these paths may be touched: git is replaced by a
// trap, and a share that is looked up takes seconds to fail.
const WAYS = {
  'include.path': (g) => fs.appendFileSync(path.join(g, 'config'), `[include]\n\tpath = ${SHARE}/x\n`),
  includeIf: (g) => fs.appendFileSync(path.join(g, 'config'), `[includeIf "onbranch:main"] path = "\\\\\\\\127.0.0.1\\\\evil\\\\x"\n`),
  'an include of an include': (g) => {
    fs.appendFileSync(path.join(g, 'config'), '[include]\n\tpath = ../more.cfg\n');
    fs.writeFileSync(path.join(g, '..', 'more.cfg'), `[core]\n\texcludesFile = ${SHARE}/x\n`);
  },
  'core.attributesFile': (g) => fs.appendFileSync(path.join(g, 'config'), `[core]\n\tattributesFile = ${SHARE}/x\n`),
  'core.worktree': (g) => fs.appendFileSync(path.join(g, 'config'), `[core]\n\tworktree = ${SHARE}\n`),
  'mailmap.file': (g) => fs.appendFileSync(path.join(g, 'config'), `[mailmap]\n\tfile = ${SHARE}/x\n`),
  'config.worktree': (g) => fs.writeFileSync(path.join(g, 'config.worktree'), `[core]\n\texcludesFile = ${SHARE}/x\n`),
  alternates: (g) => fs.writeFileSync(path.join(g, 'objects', 'info', 'alternates'), `# local\n${SHARE}/objects\n`),
  'quoted alternates': (g) => fs.writeFileSync(path.join(g, 'objects', 'info', 'alternates'), '"\\057/127.0.0.1/evil/objects"\n'),
  'alternates of alternates': (g) => {
    const other = path.join(g, '..', 'other');
    fs.mkdirSync(path.join(other, 'info'), { recursive: true });
    fs.writeFileSync(path.join(other, 'info', 'alternates'), `${SHARE}/objects\n`);
    fs.writeFileSync(path.join(g, 'objects', 'info', 'alternates'), '../../other\n');
  },
  commondir: (g) => fs.writeFileSync(path.join(g, 'commondir'), `${SHARE}\n`),
  'a .git file': (g) => {
    fs.rmSync(g, { recursive: true });
    fs.writeFileSync(g, `gitdir: ${SHARE}/.git\n`);
  },
};

test('a repo that leads to a share is refused before git is started', async () => {
  const clean = makeRepo('clean');
  const trap = { run: () => { throw new Error('git was started'); } };
  for (const [way, lay] of Object.entries(WAYS)) {
    const dir = path.join(base, 'ways', way.replace(/\W/g, '-'));
    fs.cpSync(clean, dir, { recursive: true });
    lay(path.join(dir, '.git'));
    const started = Date.now();
    await assert.rejects(locate(dir, { home: base, git: trap }), REFUSED, way);
    await assert.rejects(readBriefing(dir, { git: trap }), REFUSED, way);
    assert.ok(Date.now() - started < 1000, `${way} took ${Date.now() - started} ms`);
  }
});

test('a link in .git that leads to a share is refused', (t) => {
  const dir = makeRepo('linked');
  try {
    fs.symlinkSync(SHARE, path.join(dir, '.git', 'refs', 'tags', 'x'), 'dir');
  } catch {
    t.skip('no right to make links here');
    return;
  }
  assert.throws(() => refuseShares(dir), REFUSED);
});

test('what does not lead to a share is let through', async () => {
  const dir = makeRepo('honest');
  commit(dir, 'one', { 'a.js': 'x\n' });
  const borrower = path.join(base, 'borrower');
  git(base, ['clone', '-q', '-s', dir, borrower]);
  // The address of a remote is only used to fetch and push.
  git(borrower, ['remote', 'add', 'nas', '//127.0.0.1/evil/shop.git']);
  fs.appendFileSync(path.join(borrower, '.git', 'config'), '[include]\n\tpath = missing.cfg\n');
  const linked = path.join(base, 'linked-tree');
  git(dir, ['worktree', 'add', '-q', linked, '-b', 'side']);
  refuseShares(linked);
  refuseShares(base);
  assert.equal(await locate(borrower, { home: base }), borrower);
});
