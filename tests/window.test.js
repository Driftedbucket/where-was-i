const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '..', 'src', 'renderer');
const read = (name) => fs.readFileSync(path.join(DIR, name), 'utf8');
const html = read('index.html');
const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);

test('the window only runs its own scripts and styles', () => {
  const csp = /Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /script-src 'self'(;|$)/);
  assert.match(csp, /style-src 'self'(;|$)/);
  assert.doesNotMatch(csp, /unsafe|https?:|\*/);
  assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)/, 'inline script');
  assert.doesNotMatch(html, /<[^>]+\s(style|on\w+)=/, 'inline style or handler');
  assert.doesNotMatch(read('styles.css'), /@import|https?:/);
});

test('every script of the window is loaded, in a file that is there', () => {
  assert.deepEqual([...scripts].sort(), fs.readdirSync(DIR).filter((f) => f.endsWith('.js')).sort());
});

test('text from a repo is never read as markup', () => {
  for (const name of scripts) {
    assert.doesNotMatch(read(name), /innerHTML|outerHTML|insertAdjacentHTML|document\.write|DOMParser|\beval\(|new Function/, name);
  }
});

test('every element a script asks for by id is on the page, once', () => {
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  for (const name of scripts) {
    for (const [, id] of read(name).matchAll(/(?:\$|getElementById)\('([\w-]+)'\)/g)) assert.ok(ids.includes(id), `${name}: ${id}`);
  }
});
