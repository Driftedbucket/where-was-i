const TAGS = ['TODO', 'FIXME', 'HACK', 'XXX', 'BUG'];
const MAX_LINE = 500;        // longer lines are generated or minified
const MAX_TEXT = 200;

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
// First in the comment, give or take some decoration: `// TODO x`, `## FIXME(ana): x`, `/** @todo`.
// Not `TODO.md`, `TODO-list`, `TODO = 1`, nor a list of tags such as `TODO, FIXME`.
const FIRST = new RegExp(`^[\\s*#/;%!<>@\\[(-]*(${ANY})(?![\\w$]|[.-]\\w|\\s*=|\\s*[,|/]\\s*(?:${ANY}))(.*)$`);
// Later in the comment it takes a colon to tell a note from a mention.
const LATER = new RegExp(`[\\s(\\[](${ANY})(?:\\([^)]*\\))?:(?!:)(.*)$`);
const BARE = new RegExp(`^\\s*(${ANY})(?:\\([^)]*\\))?:(.*)$`);

const clip = (text) => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1).trimEnd()}…` : text);

function cleanNote(text) {
  return clip(text
    .replace(/^\s*\([^)]*\)/, '')                       // TODO(name)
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

module.exports = { readNote, TAGS };
