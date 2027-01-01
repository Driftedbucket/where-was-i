const test = require('node:test');
const assert = require('node:assert');
const { readNote } = require('../src/core/todos');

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
