const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { parseGrep } = require('./parse');

const TAGS = ['TODO', 'FIXME', 'HACK', 'XXX', 'BUG'];
const MAX_FOUND = 5000;      // more than anyone will read; the count then means "at least"
const MAX_OUTPUT = 16 << 20; // what git may print before it is stopped
const MAX_LINE = 500;        // longer lines are generated or minified
const MAX_TEXT = 200;
const MAX_ITEMS = 200;
const MAX_STATS = 2000;      // files asked for their edit time

// Files nobody writes notes to themselves in.
const SKIPPED = [
  '*.min.*', '*-min.js', '*.bundle.js', '*.map', '*.snap', '*.svg', '*.lock', '*-lock.json', '*-lock.yaml', '*.lockb',
  'npm-shrinkwrap.json', 'go.sum', '**/node_modules/**', 'node_modules/**', 'vendor/**',
].map((pattern) => `:(exclude,glob)${/[/]/.test(pattern) ? pattern : `**/${pattern}`}`);

// How each kind of file writes a comment: `line` marks run to the end of the line, `block` pairs
// have an end, and `star` means a line may be the middle of a /* block */.
// `bare` allows a line that is nothing but "TODO: ...", as in the middle of a Python docstring.
const C = { line: ['//'], block: [['/*', '*/']], star: true };
const HASH = { line: ['#'], block: [] };
const MARKUP = { line: ['//'], block: [['<!--', '-->'], ['/*', '*/']], star: true };
const SEMI = { line: [';', '#'], block: [] };
const PERCENT = { line: ['%'], block: [] };
const KINDS = [
  [C, 'js cjs mjs jsx ts cts mts tsx c h cc cpp cxx hpp hh m mm cs java kt kts go rs swift scala dart groovy gradle css scss sass less json jsonc json5 proto glsl hlsl wgsl v sv zig sol styl prisma'],
  [{ ...C, line: ['//', '#'] }, 'php tf hcl'],
  [{ ...HASH, bare: true }, 'py pyi pyx'],
  [HASH, 'rb sh bash zsh fish yml yaml toml pl pm r jl nix ex exs cmake mk awk tcl nim cr properties env conf graphql gql coffee'],
  [{ line: ['#'], block: [['<#', '#>']] }, 'ps1 psm1 psd1'],
  [{ line: ['--'], block: [['/*', '*/']], star: true }, 'sql'],
  [{ line: ['--'], block: [['--[[', ']]'], ['{-', '-}']] }, 'lua hs elm adb ads vhd vhdl'],
  [SEMI, 'ini cfg editorconfig asm s lisp el clj cljs cljc edn scm rkt ahk'],
  [PERCENT, 'tex sty bib erl hrl'],
  [MARKUP, 'html htm vue svelte astro xml xaml xsl csproj props targets hbs ejs cshtml razor'],
  [{ line: [], block: [['<!--', '-->']] }, 'md markdown mdx'],
  [{ line: ['::', 'REM ', 'rem '], block: [] }, 'bat cmd'],
  [{ line: ["'"], block: [] }, 'vb vbs bas'],
  [null, 'txt csv tsv log ipynb diff patch rst'],
];
const BY_EXTENSION = new Map(KINDS.flatMap(([kind, list]) => list.split(' ').map((ext) => [ext, kind])));
// Dockerfile, Makefile, .gitignore and everything unknown: a mark counts only at the start of the line.
const UNKNOWN = { line: ['//', '#', '--', ';', '%'], block: [['/*', '*/'], ['<!--', '-->']], star: true, startOnly: true };

function kindOf(file) {
  const ext = /\.([^./]+)$/.exec(file)?.[1].toLowerCase();
  const kind = BY_EXTENSION.get(ext);
  return kind === undefined ? UNKNOWN : kind;
}

// A mark inside a word is not one: the // in http://x, the # in ${#list} or url.com/#top, x--.
function isMark(line, at, mark) {
  if (!line.startsWith(mark, at)) return false;
  if (at === 0) return true;
  if (mark === '//') return line[at - 1] !== ':';
  if (mark === '%') return line[at - 1] !== '\\';
  return mark.length > 1 && mark !== '--' && mark !== '::' ? true : /\s/.test(line[at - 1]);
}

// Yields the text of each comment in a line. Strings are stepped over, so "// TODO" in quotes is not
// a comment. One line is all there is to go on: a quote without a partner is taken for an apostrophe.
function* commentsIn(line, kind) {
  let at = line.length - line.trimStart().length;
  const start = at;
  if (kind.star && /^\*(?!\/)/.test(line.slice(at))) {
    yield line.slice(at + 1).replace(/\*\/.*$/, '');
    return;
  }
  while (at < line.length) {
    const block = kind.block.find(([open]) => line.startsWith(open, at));
    if (block) {
      const from = at + block[0].length;
      const end = line.indexOf(block[1], from);
      yield line.slice(from, end < 0 ? undefined : end);
      if (end < 0) return;
      at = end + block[1].length;
    } else if (kind.line.some((mark) => isMark(line, at, mark))) {
      yield line.slice(at + kind.line.find((mark) => isMark(line, at, mark)).length);
      return;
    } else {
      const close = /["'`]/.test(line[at]) ? closingQuote(line, at) : -1;
      at = close < 0 ? at + 1 : close + 1;
    }
    if (kind.startOnly && at > start) return;
  }
}

function closingQuote(line, open) {
  for (let at = open + 1; at < line.length; at++) {
    if (line[at] === '\\') at++;
    else if (line[at] === line[open]) return at;
  }
  return -1;
}

const ANY = TAGS.join('|');
// A tag comes first in the comment, give or take some decoration such as ##, (name) or /** @.
// A file name, TODO-list, TODO = 1 or a list of tags such as TODO, FIXME is none.
const FIRST = new RegExp(`^[\\s*#/;%!<>@\\[(-]*(${ANY})(?![\\w$]|[.-]\\w|\\s*=|\\s*[,|/]\\s*(?:${ANY}))(.*)$`);
// Later in the comment it takes a colon to tell a note from a mention.
const LATER = new RegExp(`[\\s(\\[](${ANY})(?:\\([^)]*\\))?:(?!:)(.*)$`);
const BARE = new RegExp(`^\\s*(${ANY})(?:\\([^)]*\\))?:(.*)$`);

const clip = (text) => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1).trimEnd()}…` : text);

function cleanNote(text) {
  return clip(text
    .replace(/^\s*\([^)]*\)/, '')                       // a name, as in (ana)
    .replace(/^[\s\])*:!–—-]+/, '')
    .replace(/\s*(\*+\/|--+>|\*\}|#>|-\}|\]\])\s*\}?\s*$/, '') // the end of a block that was not seen as one
    .replace(/[\s*#=-]+$/, '')
    .replace(/\s+/g, ' '));
}

// { tag, text } for a line with a note in a comment, else null.
function readNote(file, line) {
  const kind = kindOf(file);
  if (!kind || line.length > MAX_LINE) return null;
  const bare = kind.bare && BARE.exec(line);
  if (bare) return { tag: bare[1], text: cleanNote(bare[2]) };
  for (const comment of commentsIn(line, kind)) {
    const m = FIRST.exec(comment) || LATER.exec(comment);
    if (m) return { tag: m[1], text: cleanNote(m[2]) };
  }
  return null;
}

// { tag: 'TASK', text } for an unticked box in a Markdown list. The boxes in .github are
// questions for whoever opens an issue or a pull request, not work left undone.
function readTask(file, line) {
  if (line.length > MAX_LINE || /^\.github\//i.test(file)) return null;
  const m = /^\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[ \]\s+(\S.*)$/.exec(line);
  if (!m) return null;
  const text = m[1]
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')  // links and pictures: their words
    .replace(/\*\*|__/g, '')
    .replace(/<!--.*?-->/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text ? { tag: 'TASK', text: clip(text) } : null;
}

// One `git grep` reads the whole project, new files included and ignored ones left out. The same
// repo config that is kept from running commands cannot change what is asked: every option is given.
const GREP = ['grep', '--untracked', '--exclude-standard', '--no-recurse-submodules', '--no-textconv', '--no-color',
  '--no-column', '--no-heading', '--no-break', '--full-name', '-H', '-I', '-z', '-n'];

// Every note in the project, in no order: { found: [{ tag, text, file, line }], capped }.
async function findTodos(git, root, { signal, maxFound = MAX_FOUND, maxOutput = MAX_OUTPUT } = {}) {
  let capped = false;
  const options = { ok: [1], signal, maxBuffer: maxOutput, onCut: () => { capped = true; } };
  const [notes, boxes] = await Promise.all([
    git.run(root, [...GREP, '-w', '-F', ...TAGS.flatMap((tag) => ['-e', tag]), '--', '.', ...SKIPPED], options),
    git.run(root, [...GREP, '-F', '-e', '[ ]', '--', ':(glob,icase)**/*.md', ':(glob,icase)**/*.markdown', ...SKIPPED], options),
  ]);
  const found = [];
  const collect = (text, read) => {
    for (const hit of parseGrep(text)) {
      const note = read(hit.file, hit.text);
      if (!note) continue;
      if (found.length >= maxFound) {
        capped = true;
        return;
      }
      found.push({ ...note, file: hit.file, line: hit.line });
    }
  };
  // Boxes first: there are few of them, and a cap must not drop them all.
  collect(boxes, readTask);
  collect(notes, readNote);
  return { found, capped };
}

async function editTimes(root, files) {
  const times = new Map();
  await Promise.all(files.slice(0, MAX_STATS).map(async (file) => {
    try {
      times.set(file, (await fs.promises.lstat(path.join(root, file))).mtimeMs);
    } catch { /* gone since git looked */ }
  }));
  return times;
}

// From what the note is, not from where it stands in the list: the list can change under a click.
const noteId = (note) => `t${crypto.createHash('sha1').update([note.file, note.line, note.tag, note.text].join('\0')).digest('hex').slice(0, 8)}`;

// The notes as the window shows them: those in files with open changes first, then the file that
// was edited last. `changed` is the Set of paths with open changes.
async function orderTodos(root, { found, capped }, changed = new Set()) {
  const isChanged = (file) => changed.has(file);
  const files = [...new Set(found.map((t) => t.file))].sort((a, b) => isChanged(b) - isChanged(a));
  const times = await editTimes(root, files);
  const sorted = [...found].sort((a, b) => (isChanged(b.file) - isChanged(a.file))
    || ((times.get(b.file) ?? 0) - (times.get(a.file) ?? 0))
    || (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line));
  return {
    total: found.length,
    capped,
    items: sorted.slice(0, MAX_ITEMS).map((note) => ({
      id: noteId(note), tag: note.tag, text: note.text, file: note.file, line: note.line, changed: isChanged(note.file),
    })),
  };
}

module.exports = { findTodos, orderTodos, readNote, readTask, TAGS };
