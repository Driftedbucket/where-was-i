// Checks what only shows up once the app is packaged or the page is on GitHub: files left out of
// the installer, a changelog that does not match the version, and links that lead nowhere.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const pkg = require('../package.json');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const relative = (file) => path.relative(ROOT, file).split(path.sep).join('/');

function filesUnder(dir) {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const file = `${dir}/${entry.name}`;
    return entry.isDirectory() ? filesUnder(file) : [file];
  });
}

// Enough of a glob for build.files: ** crosses folders, * does not.
function globToRegExp(glob) {
  const source = glob.split(/(\*\*|\*)/).map((part) => {
    if (part === '**') return '.*';
    if (part === '*') return '[^/]*';
    return part.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  }).join('');
  return new RegExp(`^${source}$`);
}
const patterns = pkg.build.files.map(globToRegExp);
const packaged = (file) => patterns.some((pattern) => pattern.test(file));

// Names a file with its exact case, so a slip that Windows forgives fails here and not on Linux.
function existsExactly(file) {
  let dir = ROOT;
  for (const part of relative(file).split('/')) {
    if (part === '') continue;
    if (part === '..' || !fs.existsSync(dir) || !fs.readdirSync(dir).includes(part)) return false;
    dir = path.join(dir, part);
  }
  return true;
}

// The files that a source file loads by a fixed relative path.
function references(file) {
  const text = read(file);
  const here = path.join(ROOT, path.dirname(file));
  const found = [];
  const collect = (pattern, resolve) => {
    for (const match of text.matchAll(pattern)) found.push(resolve(match[1]));
  };
  if (file.endsWith('.js')) {
    collect(/\brequire\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g, (name) => require.resolve(path.join(here, name)));
    collect(/\bpath\.(?:join|resolve)\(\s*__dirname\s*,((?:\s*['"][^'"]+['"]\s*,?)+)\s*\)/g,
      (parts) => path.join(here, ...[...parts.matchAll(/['"]([^'"]+)['"]/g)].map((part) => part[1])));
  }
  const local = (name) => path.join(here, name.replace(/[?#].*$/, ''));
  if (file.endsWith('.html')) collect(/\b(?:src|href)="(?![a-z]+:|#|\/\/)([^"]+)"/gi, local);
  if (file.endsWith('.css')) collect(/url\(\s*['"]?(?!data:|#)([^'")]+)['"]?\s*\)/gi, local);
  return found;
}

test('the main process and window files are in the installer', () => {
  assert.ok(existsExactly(path.join(ROOT, pkg.main)), `${pkg.main} is missing`);
  assert.ok(packaged(pkg.main), `${pkg.main} is not covered by build.files`);
  for (const file of filesUnder('src')) {
    assert.ok(packaged(file), `${file} is not covered by build.files`);
    for (const target of references(file)) {
      const name = relative(target);
      assert.ok(existsExactly(target), `${file} uses ${name}, which does not exist`);
      if (fs.statSync(target).isFile()) {
        assert.ok(packaged(name), `${file} uses ${name}, which is not covered by build.files`);
      }
    }
  }
});

test('the icons are there and in the installer', () => {
  const icons = [pkg.build.win.icon, pkg.build.mac.icon, pkg.build.linux.icon, 'assets/icon.png'];
  for (const icon of icons) {
    assert.ok(existsExactly(path.join(ROOT, icon)), `${icon} is missing`);
    assert.ok(packaged(icon), `${icon} is not covered by build.files`);
  }
});

test('the newest changelog entry is this version', () => {
  const headings = [...read('CHANGELOG.md').matchAll(/^## (.+)$/gm)].map((match) => match[1].trim());
  const newest = headings.find((heading) => heading !== 'Unreleased');
  assert.match(newest, /^\d+\.\d+\.\d+ \((\d{4}-\d{2}-\d{2}|unreleased)\)$/);
  assert.equal(newest.split(' ')[0], pkg.version);
});

test('package-lock.json is for this package.json', () => {
  const lock = require('../package-lock.json');
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[''].version, pkg.version);
  assert.deepEqual(lock.packages[''].devDependencies, pkg.devDependencies);
  assert.deepEqual(lock.packages[''].dependencies, pkg.dependencies);
});

test('every relative link in the docs leads somewhere', () => {
  const docs = [...fs.readdirSync(ROOT), ...filesUnder('docs'), ...filesUnder('.github')]
    .filter((file) => file.endsWith('.md'));
  // GitHub's heading anchors: lower case, punctuation dropped, spaces to dashes.
  const anchors = (file) => [...fs.readFileSync(file, 'utf8').matchAll(/^#+ (.+)$/gm)]
    .map((match) => match[1].trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-'));
  const broken = [];
  for (const doc of docs) {
    const text = read(doc).replace(/^```[\s\S]*?^```/gm, '');
    const links = [...text.matchAll(/\]\(([^)\s]+)[^)]*\)|\b(?:src|href)="([^"]+)"/g)].map((match) => match[1] || match[2]);
    for (const link of links) {
      if (/^[a-z][a-z+.-]*:/i.test(link)) continue;
      const [name, anchor] = decodeURIComponent(link).split('#');
      const target = name ? path.join(ROOT, path.dirname(doc), name) : path.join(ROOT, doc);
      if (!existsExactly(target)) broken.push(`${doc}: ${link}`);
      else if (anchor && !anchors(target).includes(anchor)) broken.push(`${doc}: ${link} (no such heading)`);
    }
  }
  assert.deepEqual(broken, []);
});
