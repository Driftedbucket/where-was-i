const test = require('node:test');
const assert = require('node:assert');
const { folderFrom } = require('../src/main/args');

const linux = { packaged: true, cwd: '/home/me/code', platform: 'linux' };
const win = { packaged: true, cwd: 'C:\\code', platform: 'win32' };

test('no folder given', () => {
  assert.equal(folderFrom(['where-was-i'], linux), null);
  assert.equal(folderFrom(['where-was-i', '--demo', ''], linux), null);
  assert.equal(folderFrom(['electron', '.', '--demo'], { ...linux, packaged: false }), null);
});

test('a folder relative to where the command was typed', () => {
  assert.equal(folderFrom(['where-was-i', 'shop'], linux), '/home/me/code/shop');
  assert.equal(folderFrom(['where-was-i', '.'], linux), '/home/me/code');
  assert.equal(folderFrom(['where-was-i.exe', '..\\work\\shop'], win), 'C:\\work\\shop');
});

test('an absolute folder stays as it is', () => {
  assert.equal(folderFrom(['where-was-i', '/srv/shop'], linux), '/srv/shop');
  assert.equal(folderFrom(['where-was-i.exe', 'D:\\shop'], win), 'D:\\shop');
});

test('skips flags wherever they are', () => {
  assert.equal(folderFrom(['where-was-i', '--allow-file-access', '-x', 'shop', '--screenshot=a.png'], linux), '/home/me/code/shop');
});

test('an unpackaged start names the app first', () => {
  const dev = { ...linux, packaged: false };
  assert.equal(folderFrom(['electron', '--inspect', '.', 'shop'], dev), '/home/me/code/shop');
});

test('survives the quote Windows leaves after a trailing backslash', () => {
  assert.equal(folderFrom(['where-was-i.exe', 'D:\\shop"'], win), 'D:\\shop');
  assert.equal(folderFrom(['where-was-i.exe', 'D:"'], win), 'D:\\');
});
