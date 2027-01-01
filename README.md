<p align="center"><img src="assets/logo.svg" width="128" alt="where-was-i logo: a ghost peeking out of an open book with a red ribbon bookmark"></p>

# where-was-i

A desktop app for picking a project back up. Open one and see your last commits, your open changes and
your unfinished TODOs, with one paragraph on top that says where you left off.

Projects are books on a shelf. Opening one turns to the page with the ribbon.

![An open book with the summary, last commits, open changes and TODOs of a project](docs/book.png)

It is the fifth of its family, after [agent-peek](https://github.com/Driftedbucket/agent-peek), the aquarium
for Claude Code sessions, [port-peek](https://github.com/Driftedbucket/port-peek), the harbour of
listening ports, [repo-radar](https://github.com/Driftedbucket/repo-radar), the radar of git repos
with work waiting, and [disk-cleaner](https://github.com/Driftedbucket/disk-cleaner), the attic of old
build folders.

## Run from source

Needs Node.js 22 or newer, and git on your `PATH`.

```sh
git clone https://github.com/Driftedbucket/where-was-i.git
cd where-was-i
npm install
npm start        # your real projects
npm run demo     # pretend projects; nothing real is read
npm test         # works in temp folders only
```

There is no release to download yet. `npm run dist` builds an installer for your own system in
`dist/`. It is not signed, so Windows or macOS may warn when you copy it to another computer.

## Open a project

- **Press the button** and pick a folder.
- **Drop a folder** on the window.
- **Pick a book** from the shelf, which keeps the last 24 projects you opened.
- **Name it on the command line:** `npm start -- path/to/project`. If the app is already running, the
  project opens in that window.

Any folder inside a git repo will do; the whole repo is opened. Taking a book off the shelf only
forgets it. The project itself is not touched.

## What it shows

- **The summary.** Two to five sentences: when you were last here and on which branch, anything left
  half done, what you were working on, what is open now, and what to pick up next. You can copy it.
- **Last commits.** The newest 20 on the branch you are on, with the files and lines each one
  changed. Yours are told apart from other people's by your git email address.
- **Open changes.** Staged, unstaged, untracked and conflicted files, the last edited first.
- **Unfinished TODOs.** `TODO`, `FIXME`, `HACK`, `XXX` and `BUG` in comments, and unticked `- [ ]`
  boxes. The ones in files you were changing come first.
- **Loose ends.** A merge, rebase, cherry-pick, revert or bisect you never finished, stashes, and how
  far the branch is ahead of or behind its upstream, as of your last fetch.

A changed file or a TODO opens in your editor. Without an editor the app can find, it is shown in its
folder instead. The project itself opens in your file manager, editor or a terminal.

The project is read when you open it, when you come back to the window, and when you ask.

## How it works

```mermaid
flowchart LR
  project[("your project")]
  subgraph MAIN["Main process"]
    locate["locate<br/>find the repo"] --> git["git<br/>commits and changes"]
    locate --> todos["todos<br/>tags in comments"]
    git & todos --> summary["summary<br/>plain rules, no AI"]
    summary --> briefing["briefing"]
    opener["open in the editor,<br/>folder or terminal"]
  end
  win["Window"]
  shelf[("shelf.json")]
  project -. "reads only" .-> git & todos
  briefing -- state --> win
  briefing --> shelf
  win -- "open, by id" --> opener
```

The shapes the parts share are in [docs/CONTRACT.md](docs/CONTRACT.md). The reasons behind the main
decisions, and the known gaps, are in [NOTES.md](NOTES.md).

## Is it safe?

**It only reads.** Nothing in a project is changed. git is started so that it takes no locks, so it
does not get in the way of your editor or a commit you are making.

**Opening a project does not run its code.** A repo's own git config can name programs for git to
run. They are switched off, because you may open a repo someone else made. See
[SECURITY.md](SECURITY.md) for the list. Your editor and terminal are ordinary programs with their
own rules, and they only start when you press their button.

**Nothing leaves your computer.** There are no accounts and no telemetry, and the app never fetches.
The summary is put together on your computer from what git and your files say, by plain rules. No AI
reads your code.

**What it remembers** is the shelf: the path, name and branch of each project, when you were there,
and how many changes and TODOs were open. That is `shelf.json` in the app's user-data folder.

## Trouble?

- **"… is not a git project yet."** The folder is not inside a git repo. Run `git init` in it, or open
  the folder that holds the `.git`.
- **My commits are shown as someone else's.** They were made with another email address than
  `git config user.email` gives in that project.
- **A commit is missing.** Only the newest 20 on the current branch are shown. It may be on another
  branch.
- **A TODO is missing.** It has to be in capitals, as a whole word, in a comment. Ignored files, lock
  files, minified files and binaries are not searched.
- **Ahead and behind look wrong.** They are as fresh as your last `git fetch`.
- **Something could not be read.** The window says which part, and still shows the rest.

## Licence

[MIT](LICENSE). The Barlow typeface is under the [SIL Open Font License](src/renderer/fonts/OFL.txt).
