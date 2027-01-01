const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { base, git, makeRepo, commit } = require('./helpers/repos');
const { locate } = require('../src/core/locate');

// The search stops here, so that a repo the temp folder happens to be in plays no part.
const home = base;

test('a project is found from its root, a folder in it, a file in it and its .git', async () => {
  const dir = makeRepo('shop');
  commit(dir, 'first', { 'src/café bar/cart.js': 'x' });
  for (const from of ['.', 'src/café bar', 'src/café bar/cart.js', '.git']) {
    assert.equal(await locate(path.join(dir, from), { home }), dir, from);
  }
});

test('a linked worktree, whose .git is a file, is a project of its own', async () => {
  const dir = makeRepo('trunk');
  commit(dir, 'first');
  const linked = path.join(base, 'linked');
  git(dir, ['worktree', 'add', '-q', linked, '-b', 'side']);
  assert.equal(await locate(linked, { home }), linked);
});

test('a folder that is gone, and one that is no project', async () => {
  await assert.rejects(locate(path.join(base, 'gone'), { home }), { message: 'That folder is not there any more.' });
  const plain = path.join(base, 'plain');
  fs.mkdirSync(plain);
  await assert.rejects(locate(plain, { home }), { message: 'plain is not a git project yet.' });
  // An empty .git folder is nothing to git either.
  fs.mkdirSync(path.join(plain, '.git'));
  await assert.rejects(locate(plain, { home }), { message: 'plain is not a git project yet.' });
});

test('a repo that is the home folder counts only when home is what was opened', async () => {
  const dotfiles = makeRepo('dotfiles');
  const notes = path.join(dotfiles, 'notes');
  fs.mkdirSync(notes);
  await assert.rejects(locate(notes, { home: dotfiles }), { message: 'notes is not a git project yet.' });
  assert.equal(await locate(dotfiles, { home: dotfiles }), dotfiles);
});

test('a repo whose config points its files at another folder is refused', async () => {
  const dir = makeRepo('elsewhere');
  git(dir, ['config', 'core.worktree', base.replace(/\\/g, '/')]);
  await assert.rejects(locate(dir, { home }), /elsewhere keeps its files in another folder\./);
});

test('without git it says so', async () => {
  const none = { run: () => Promise.reject(Object.assign(new Error('git is not installed'), { exitCode: 'ENOENT' })) };
  await assert.rejects(locate(makeRepo('no-git'), { home, git: none }), { message: 'git is not installed.' });
});
