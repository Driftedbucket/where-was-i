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
| `filter.*` drivers | A program each file passes through before it is compared |
| `diff.external` and diff drivers | A program that replaces git's own diff |
| `textconv` | A program that turns a file into text before the diff |
| Signature programs such as `gpg.program` | A program that checks a commit's signature |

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
