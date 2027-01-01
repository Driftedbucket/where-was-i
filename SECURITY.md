# Security

where-was-i opens projects you may not have written. Looking at one must not run anything in it, and
must not change it. These rules come before every feature. [docs/CONTRACT.md](docs/CONTRACT.md) has
the exact wording the code is held to.

## What opening a project switches off

A repo's own `.git/config` and attributes can name programs, and git would start them for an ordinary
`status`, `diff` or `log`. In a repo from someone else, that is someone else's code. Switched off:

| Setting | What it would run |
|---|---|
| `core.fsmonitor` | A program asked which files changed |
| `filter.*` drivers, your own git-lfs too | A program each file passes through before it is compared. git-lfs also takes commands from the repo's config |
| `diff.external` and diff drivers | A program that replaces git's own diff |
| `textconv` | A program that turns a file into text before the diff |
| Hooks | A program started when git writes its index |
| Signature programs such as `gpg.program` | A program that checks a commit's signature |

## Network shares

On Windows, only looking at a path like `\\host\share` signs you in to that computer, and gives it your
user name and a hash of your password. A repo can hold such paths where git follows them by itself. So
before git is started, these are read as plain text, and a repo that names a share other than the one it
is on is refused:

- every value in `.git/config`, `config.worktree` and the files they include, except in sections that are
  only used for fetching, pushing and the like
- `objects/info/alternates`, and those of the object folders it names
- a `.git` file and `commondir`
- links anywhere inside the git folder

Not covered:

- **A `.git` file deeper in the project**, in a submodule or in a repo inside the repo. git looks at where
  it points while listing files. Finding them first would mean walking through every folder.
- **Other ways to the network.** A drive letter you connected to a share, or a folder such as `/net` that
  a Mac or Linux computer connects by itself, looks like any local path.
- **Changes made in between.** The check comes just before git runs, not at the same moment.

A cloned repo does not bring these along: git does not check out a `.git`. They come with a project handed
over as a folder or an archive.

## What it does with your files

- **It only reads.** Nothing in a project is changed. git takes no locks.
- **It never uses the network.** No fetching, no telemetry, no accounts. The summary is worked out on
  your computer.
- **No shell.** Every program is started with a list of arguments, so a branch or file name cannot
  become a command.
- **Files are shown, never run.** A file opens in the editor, or is shown in its folder when there is no
  editor. It is never handed to the system's default program, which would run a `.bat`.
- **Text from a repo is only text.** Commit messages, file names and TODOs are never treated as HTML.
- **The window cannot choose a path.** It names things by id, and the main process looks them up in its
  own state. The one exception is a folder you drop on the window, whose path comes from Electron.
- **Access tokens in a remote's address are not shown.** The address is cut down to the host and the
  path.

The shelf of recent projects is kept in `shelf.json` in the app's user-data folder. It holds paths,
names, branches, dates and counts, not your code.

## What it does not protect against

- **Your editor and terminal.** Once you open a project in them, their rules apply, not these. An editor
  can offer to run a project's tasks, and git in a terminal uses the repo's own config again. For a repo
  you do not trust, answer no when the editor asks whether you do.
- **What is written in the project.** A commit message or a TODO can say anything, and the summary may
  repeat it. Do not take it as advice from the app.
- **A flaw in git itself.** Keep git up to date.

## Reporting a problem

A project that changes, or that gets something to run, just by being opened here counts as a security
problem. So does anything that leaves the computer.

Report it privately through
[GitHub's security advisories](https://github.com/Driftedbucket/where-was-i/security/advisories/new),
not in a public issue. Say what you did, what happened and which version you used.
