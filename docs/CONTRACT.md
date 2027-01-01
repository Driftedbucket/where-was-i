# Contract between the parts

where-was-i is built by several people at once. This file fixes the shapes they share, so each part
can be written and tested against it alone. Change it in its own commit, and tell the others.

## The idea

"Where was I?" is what you say when you pick a book back up. Projects are books on a shelf. Opening
one turns to the page you left off at: a one-paragraph summary, your last commits, your open changes
and your unfinished TODOs.

## Layout and owners

| Path | Owner | What |
|---|---|---|
| `src/core/git.js`, `parse.js`, `locate.js`, `todos.js`, `summary.js`, `briefing.js` | Core | Reading a project and writing its summary |
| `src/core/recents.js`, `src/main/*` | Platform | The Electron app, the shelf on disk, opening things |
| `src/renderer/*`, `src/core/demo.js` | Frontend | The window and the pretend projects |
| `.github/*`, `assets/*`, `scripts/*`, `README.md`, `CHANGELOG.md`, `NOTES.md`, `SECURITY.md`, `CONTRIBUTING.md` | Release | CI, installers, icons, docs |

Plain CommonJS, Node 22+, no runtime dependencies, tests on `node --test` in `tests/<module>.test.js`.
Tests that need a repo make one in their own `fs.mkdtemp` folder. Renderer files are plain scripts,
with pure logic in `view-helpers.js` so that Node can test it.

## Safety rules

These outrank every feature.

1. **Read only.** Nothing in a project is ever changed. git takes no locks and never uses the network.
2. **Opening a project never runs its code.** A repo's own config can name commands (fsmonitor, filter
   drivers, external diff, textconv, signature programs). All are switched off.
3. **No shell.** Every program is started with an argument list.
4. **The window names things by id.** The main process looks them up in its own state. The one
   exception is a folder dropped on the window, whose path comes from Electron's `webUtils`.
5. **Files are shown, never run.** A file opens in the editor, or is shown in its folder when there is
   no editor. It is never handed to the system's default program: that would run a `.bat`.
6. **Text from a repo is text.** The window uses `textContent`, never `innerHTML`, for it.
7. **Nothing leaves the computer.** The summary is worked out locally.

## Briefing

```js
{
  id: 'a1b2c3d4e5f6',          // first 12 hex of sha1(root)
  root: 'C:\\Users\\me\\code\\shop',
  name: 'shop',                // folder name
  remote: 'github.com/me/shop' | null,   // no scheme, user or token
  branch: 'feat/cart' | null,  // null when detached
  detached: false,
  upstream: 'origin/feat/cart' | null,
  upstreamState: 'remote',     // 'remote' | 'local' (it tracks another local branch) | 'gone' (set, but there
                               // is no such branch) | null (none set). Only 'remote' can mean pushed.
  ahead: 2, behind: 0,         // against the upstream as last fetched; null when it is gone or not set
  identity: true,              // false when git has no user.email here, so nobody can say what is yours
  stashes: 1,
  operation: null,             // 'merge' | 'rebase' | 'cherry-pick' | 'revert' | 'bisect' | 'am' left half done
  commits: [{                  // newest first on HEAD, at most 20; [] in a repo without commits
    hash, short, subject,
    author: 'Me', mine: true,  // mine: author email is this repo's user.email
    date: 1734567890000,       // author date, ms
    files: 3, added: 41, removed: 7,
    area: 'src/cart' | null,   // folder most of its files are in, for the summary; may be left out
  }],
  changes: {
    staged: 1, unstaged: 3, untracked: 1, conflicted: 0,
    total: 4,                  // distinct files
    files: [{                  // most recently edited first, at most 200
      id: 'c3f9a1b20', path: 'src/cart.js',   // from the path, so an old id never means another file
      status: 'M',             // M A D R U ?
      staged: true,            // some of it is staged
      partly: false,           // staged, and edited again since
      added: 12, removed: 3,   // against HEAD; null when binary, untracked, in conflict or unknown
      modified: 1734567890000 | null,      // mtime, null when deleted
    }],
  },
  todos: {
    total: 31,                 // up to the scan's own cap
    capped: false,             // true when the cap was hit: total means "at least"
    items: [{                  // in changed files first, then newest-edited file, at most 200
      id: 't81c0de77',         // from file, line and text, for the same reason
      tag: 'TODO',             // 'TODO' | 'FIXME' | 'HACK' | 'XXX' | 'BUG' | 'TASK' (an unticked `- [ ]`)
      text: 'apply the voucher before tax',   // no comment marks, at most 200 characters
      file: 'src/cart.js', line: 88,
      changed: true,           // the file has open changes
    }],
  },
  lastTouched: 1734567890000 | null,   // newest of: when you last committed (commit date), newest edited changed file
  summary: 'You were last here ...',   // one paragraph, plain text, no markup
  warnings: ['TODOs could not be read: ...'],   // parts that failed; the rest is still shown
  readAt: 1734567890000,
}
```

## Core

```js
const { locate } = require('./locate');
await locate(folder, { home })        // -> root of the repo the folder is in
// Throws an Error whose message fits the window: 'That folder is not there any more.',
// 'shop is not a git project yet.' A repo that is the home folder itself counts only when the home
// folder is what was opened, so a plain folder never borrows it.

const { readBriefing } = require('./briefing');
await readBriefing(root, { now, signal })   // -> Briefing
// Throws only when git is missing or the folder is no repo. Any smaller failure is a warning.

const { summarise } = require('./summary');
summarise(briefing, { now })          // -> string. Pure.
```

TODOs are looked for in files git tracks or would track, never in ignored ones, and not in
lock files, minified files or binaries. A tag counts in capitals and as a whole word, in a comment.

**The summary** answers, in this order and only where there is something to say: when you were last
here and on which branch; anything half done (a merge, conflicts); what you were working on (last commits
and the part of the tree they touched); what is open now; what to pick up next. 2 to 5 sentences,
in the second person, and it reads like a person wrote it, with right plurals and no empty phrases.
It must never claim more than the data shows: commits by others are not "yours".

## Platform

The shelf lives in `userData/shelf.json`.

```js
// Book
{ id, root, name, lastOpened, lastTouched, branch, openChanges: 4, todos: 31, missing: false }
```

### State (what the window gets)

```js
{
  shelf: [Book],               // last opened first, at most 24
  current: Briefing | null,    // null: no project open, the shelf is all there is
  loading: { name: 'shop', again: false } | null,   // again: the open project is being re-read
  error: null | 'shop is not a git project yet.',
  demo: false, platform: 'win32', home: 'C:\\Users\\me',
}
```

### Window API (preload, `window.whereWasI`)

```js
getState()                 // -> State
onState(cb)                // -> unsubscribe
chooseProject()            // folder picker, then opens it -> Result
openDropped(file)          // a File from a drop event -> Result
openBook(id)               // -> Result
forgetBook(id)             // off the shelf; the project is not touched -> Result
refresh()                  // read the open project again -> Result
closeProject()             // back to the shelf -> Result
openChange(id)             // the file in the editor -> Result
openTodo(id)               // the file at that line in the editor -> Result
openFolder() openEditor() openTerminal()   // the open project -> Result
copySummary()              // -> Result
```

`Result` is `{ ok, message }`; a cancelled picker is `{ ok: false, message: '' }`.
The open project is read again when the window gets focus. Only the newest request counts: a slow
read must never replace a project opened after it.

### Demo

`src/core/demo.js` exports `createDemoWorld({ now })` -> `{ shelf(): [Book], read(id): Promise<Briefing> }`.
It touches no files and builds its summaries with the real `summarise`.

### Command line

`where-was-i [folder]` opens that folder; a second start hands its folder to the running window.
`--demo`; for development, `--screenshot=<file>` captures the window after `WHERE_WAS_I_SHOT_DELAY` ms
(4000) and quits, and `WHERE_WAS_I_SCRIPT` runs in the page at half that time.

## Commits

[Conventional Commits](https://www.conventionalcommits.org): `type(scope): what the user gets`, such as
`feat(todos): find unticked boxes in Markdown`. Types: feat, fix, docs, test, refactor, perf, style,
build, ci, chore. Small commits, each one working.
