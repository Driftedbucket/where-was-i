const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { git: shell, makeRepo, write, commit, touch } = require('./helpers/repos');
const { createGit } = require('../src/core/git');
const { findTodos, orderTodos, readNote, readTask } = require('../src/core/todos');

const git = createGit();

test('a note in a comment is found in many languages', () => {
  const cases = [
    ['a.js', '// TODO: apply the voucher', 'TODO', 'apply the voucher'],
    ['a.js', '  save(cart); // FIXME(ana): loses the last item', 'FIXME', 'loses the last item'],
    ['a.js', "open('http://x.y'); // TODO use https", 'TODO', 'use https'],
    ['a.js', '/* HACK: wait for the font */ draw();', 'HACK', 'wait for the font'],
    ['a.js', ' * TODO - write this down', 'TODO', 'write this down'],
    ['a.js', '/** @TODO tidy up */', 'TODO', 'tidy up'],
    ['a.js', '// slow on big carts. TODO: index it', 'TODO', 'index it'],
    ['a.tsx', '      {/* TODO: empty state */}', 'TODO', 'empty state'],
    ['a.c', '/* XXX off by one? */', 'XXX', 'off by one?'],
    ['a.css', '/* TODO dark theme', 'TODO', 'dark theme'],
    ['a.py', "x = 'it''s'  # TODO: don't", 'TODO', "don't"],
    ['a.py', '    TODO: explain the units', 'TODO', 'explain the units'],
    ['a.sh', '## BUG: fails on a Mac ##', 'BUG', 'fails on a Mac'],
    ['a.yml', "name: don't stop # TODO pin it", 'TODO', 'pin it'],
    ['a.sql', 'select 1; -- TODO add an index', 'TODO', 'add an index'],
    ['a.lisp', ';; TODO tail call', 'TODO', 'tail call'],
    ['a.tex', '% TODO cite', 'TODO', 'cite'],
    ['a.html', '<p>Hi</p> <!-- TODO: real words -->', 'TODO', 'real words'],
    ['README.md', '<!-- TODO: screenshot -->', 'TODO', 'screenshot'],
    ['Dockerfile', '# TODO smaller base', 'TODO', 'smaller base'],
    ['a.ps1', '<# TODO: sign it #>', 'TODO', 'sign it'],
    ['a.js', '// [TODO] tests', 'TODO', 'tests'],
    ['a.js', '// TODO', 'TODO', ''],
  ];
  for (const [file, line, tag, text] of cases) assert.deepEqual(readNote(file, line), { tag, text }, `${file}: ${line}`);
});

test('the same letters outside a note do not count', () => {
  const cases = [
    ['a.js', "const title = 'TODO list';"],
    ['a.js', 'const s = "// TODO: not a comment";'],
    ['a.js', 'const TODO_LIST = []; // all of them'],
    ['a.js', 'render(TODO);'],
    ['a.js', 'const left = total % TODO;'],
    ['a.js', "fetch('https://x.y/TODO')"],
    ['a.js', '// see TODO.md'],
    ['a.js', '// TODO, FIXME and HACK are tags'],
    ['a.js', '// the TODO tab opens first'],
    ['a.js', '// TODO = 1;'],
    ['a.js', "// 'TODO' | 'FIXME'"],
    ['a.js', '// call 555-XXX-XXXX'],
    ['a.js', '// todo: in small letters'],
    ['a.sh', 'echo ${#TODO}'],
    ['a.md', '# TODO'],
    ['a.md', 'TODO: this is plain text'],
    ['a.txt', '# TODO: notes'],
    ['a.js', `${'x'.repeat(600)} // TODO: minified`],
  ];
  for (const [file, line] of cases) assert.equal(readNote(file, line), null, `${file}: ${line}`);
});

test('a very long note is cut', () => {
  const { text } = readNote('a.js', `// TODO ${'word '.repeat(60)}`);
  assert.ok(text.length <= 200 && text.endsWith('…'), text);
});

test('unticked boxes in Markdown lists are tasks', () => {
  assert.deepEqual(readTask('a.md', '- [ ] Write **the** [docs](https://x.y)'), { tag: 'TASK', text: 'Write the docs' });
  assert.deepEqual(readTask('a.md', '  1. [ ] Second thing'), { tag: 'TASK', text: 'Second thing' });
  for (const line of ['- [x] done', 'a [ ] in a sentence', '- [ ]', '- [ ](x)']) assert.equal(readTask('a.md', line), null, line);
  assert.equal(readTask('.github/PULL_REQUEST_TEMPLATE.md', '- [ ] I ran the tests'), null);
});

test('a project is searched: new files too, but not ignored, generated or binary ones', async () => {
  const dir = makeRepo('search');
  commit(dir, 'first', {
    '.gitignore': 'secret/\n',
    'src/cart.js': 'one\n// TODO: tracked\n',
    'docs/Plan.MD': '- [ ] a box\n- [x] a tick\n',
    'src/boxes.js': '// - [ ] not Markdown\n',
    'package-lock.json': '// TODO: lock\n',
    'web/app.min.js': '// TODO: minified\n',
    'web/node_modules/x/index.js': '// TODO: theirs\n',
    'logo.bin': '\0// TODO: binary\n',
  });
  write(dir, 'src/new café.js', '// FIXME: untracked\r\n');
  write(dir, 'secret/key.js', '// TODO: ignored\n');
  // None of these may change the answer.
  shell(dir, ['config', 'grep.column', 'true']);
  shell(dir, ['config', 'color.grep', 'always']);
  const { found, capped } = await findTodos(git, dir);
  assert.equal(capped, false);
  assert.deepEqual(found.sort((a, b) => (a.file < b.file ? -1 : 1)), [
    { tag: 'TASK', text: 'a box', file: 'docs/Plan.MD', line: 1 },
    { tag: 'TODO', text: 'tracked', file: 'src/cart.js', line: 2 },
    { tag: 'FIXME', text: 'untracked', file: 'src/new café.js', line: 1 },
  ]);
});

test('a project without notes, and one without files', async () => {
  const dir = makeRepo('quiet');
  assert.deepEqual(await findTodos(git, dir), { found: [], capped: false });
  write(dir, 'a.js', 'x\n');
  assert.deepEqual(await findTodos(git, dir), { found: [], capped: false });
});

test('a cap keeps a huge project quick, and says so', async () => {
  const dir = makeRepo('huge');
  write(dir, 'a.js', '// TODO: again\n'.repeat(500));
  const few = await findTodos(git, dir, { maxFound: 20 });
  assert.deepEqual([few.found.length, few.capped], [20, true]);
  const cut = await findTodos(git, dir, { maxOutput: 400 });
  assert.equal(cut.capped, true);
  assert.ok(cut.found.length > 0 && cut.found.length < 500, String(cut.found.length));
});

test('changed files come first, then the file edited last, each in line order', async () => {
  const dir = makeRepo('order');
  const at = Date.UTC(2024, 11, 1);
  ['old.js', 'new.js', 'changed.js'].forEach((file, i) => {
    write(dir, file);
    touch(dir, file, at + [1, 2, 0][i] * 60_000);
  });
  const todo = (file, line) => ({ tag: 'TODO', text: 'x', file, line });
  const found = [todo('old.js', 1), todo('new.js', 9), todo('new.js', 2), todo('changed.js', 1), todo('gone.js', 1)];
  const { total, items } = await orderTodos(dir, { found, capped: false }, new Set(['changed.js']));
  assert.equal(total, 5);
  assert.deepEqual(items.map((t) => [t.file, t.line, t.changed]), [
    ['changed.js', 1, true], ['new.js', 2, false], ['new.js', 9, false], ['old.js', 1, false], ['gone.js', 1, false],
  ]);
  // An id belongs to the note, wherever it is in the list.
  assert.equal(new Set(items.map((t) => t.id)).size, 5);
  const [alone] = (await orderTodos(dir, { found: [found[0]], capped: false })).items;
  assert.match(alone.id, /^t[0-9a-f]{8}$/);
  assert.equal(alone.id, items.find((t) => t.file === 'old.js').id);
  assert.equal(fs.existsSync(path.join(dir, 'gone.js')), false);
});

test('at most 200 notes are listed, and all are counted', async () => {
  const found = Array.from({ length: 250 }, (_, i) => ({ tag: 'TODO', text: 'x', file: 'a.js', line: i + 1 }));
  const { total, items } = await orderTodos(makeRepo('many'), { found, capped: false });
  assert.deepEqual([total, items.length], [250, 200]);
});
