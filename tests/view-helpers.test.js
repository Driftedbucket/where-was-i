const test = require('node:test');
const assert = require('node:assert');
const view = require('../src/renderer/view-helpers');

const { DAY } = view;
const MIN = 60_000;

test('ages read naturally', () => {
  const now = 1_000 * DAY;
  const at = (ms) => view.age(now - ms, now);
  assert.equal(view.age(null, now), '');
  assert.equal(at(20_000), 'just now');
  assert.equal(at(-5 * MIN), 'just now'); // a clock that is a little behind
  assert.equal(at(MIN), '1 minute ago');
  assert.equal(at(59 * MIN), '59 minutes ago');
  assert.equal(at(60 * MIN), '1 hour ago');
  assert.equal(at(DAY), 'yesterday');
  assert.equal(at(12 * DAY), '12 days ago');
  assert.equal(at(95 * DAY), '3 months ago');
  assert.equal(at(364 * DAY), '12 months ago');
  assert.equal(at(400 * DAY), 'a year ago');
  assert.equal(at(800 * DAY), '2 years ago');
});

test('plural picks the right word', () => {
  assert.equal(view.plural(1, 'commit'), '1 commit');
  assert.equal(view.plural(0, 'commit'), '0 commits');
  assert.equal(view.plural(2, 'stash', 'stashes'), '2 stashes');
});

test('paths are shortened to ~ only inside the home folder', () => {
  assert.equal(view.shortPath('C:\\Users\\me\\code\\shop', 'c:\\users\\me', 'win32'), '~\\code\\shop');
  assert.equal(view.shortPath('/home/me/shop', '/home/me/', 'linux'), '~/shop');
  assert.equal(view.shortPath('/home/me', '/home/me', 'linux'), '~');
  assert.equal(view.shortPath('/home/meg/shop', '/home/me', 'linux'), '/home/meg/shop');
  assert.equal(view.shortPath('/Home/me/shop', '/home/me', 'linux'), '/Home/me/shop');
  assert.equal(view.shortPath('~/code/shop', '', 'linux'), '~/code/shop');
});

test('errors lose the words Electron adds', () => {
  assert.equal(view.cleanError(new Error("Error invoking remote method 'book:open': Error: That folder is not there any more.")), 'That folder is not there any more.');
  assert.equal(view.cleanError(new Error('Plain')), 'Plain');
  assert.equal(view.cleanError(undefined), 'Something went wrong.');
});

test('a path comes apart before its file name', () => {
  assert.deepEqual(view.splitPath('src/cart/total.js'), { dir: 'src/cart', name: '/total.js' });
  assert.deepEqual(view.splitPath('README.md'), { dir: '', name: 'README.md' });
});
