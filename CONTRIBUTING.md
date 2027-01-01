# Contributing

## Who owns what

where-was-i is split into Core (reading a project and writing its summary), Platform (the Electron
app, the shelf and opening things), Frontend (the window and the demo) and Release (CI, installers,
icons, docs). [docs/CONTRACT.md](docs/CONTRACT.md) lists the paths each part owns and the shapes they
share. Stay inside your paths. If a shared shape has to change, change the contract in its own commit
and tell the others.

## Run and test

```sh
npm ci          # once
npm start       # the app, with your real projects
npm run demo    # the app with pretend projects
npm test        # node --test, no network needed
```

Needs Node.js 22 or newer and git. Tests that need a repo make one in their own `fs.mkdtemp` folder,
never in a real project. git needs `user.name`, `user.email` and ideally `init.defaultBranch` set; CI
sets all three.

## Safety comes first

The safety rules in [docs/CONTRACT.md](docs/CONTRACT.md) outrank every feature. A pull request that
breaks one is not merged, however useful it is. Before adding a git command, have an answer to each of
these:

1. Can it change anything, or take a lock?
2. Can it use the network?
3. Can the repo's own config make it run a program? If so, switch that off, and test it with a repo that
   tries.

## The summary

It may only say what the briefing shows. Write a test for a new sentence, and one for when it must stay
away. Check one and many: "1 files" is a bug.

## Screenshots

The README picture comes from demo mode, never from a real project, which would show your own work:

```sh
WHERE_WAS_I_SCRIPT="whereWasI.getState().then((s) => whereWasI.openBook(s.shelf.find((b) => b.name === 'shop').id))" \
  WHERE_WAS_I_SHOT_DELAY=6000 npx electron . --demo --screenshot=docs/book.png
```

`WHERE_WAS_I_SCRIPT` runs JavaScript in the page halfway through the delay; here it opens a book.

## Icons

Edit `assets/logo.svg`, then run `npm run icons` and commit the images it writes. Parts marked
`class="fine"`, one to a line, are left out below 32 pixels. Check that the 16 px one still reads.

## Commits

Unlike its siblings, this repo uses [Conventional Commits](https://www.conventionalcommits.org):

```text
type(scope): what the user gets

Why, when it is not obvious.
```

| Type | For |
|---|---|
| `feat` | Something new the user can see or do |
| `fix` | Something that was wrong and now is not |
| `docs` | Documentation only |
| `test` | Tests only |
| `refactor` | Code that changes shape but not behaviour |
| `perf` | The same result, faster |
| `style` | Formatting only, not the look of the window; that is `feat` or `fix` |
| `build` | Packaging, icons and dependencies |
| `ci` | GitHub Actions and Dependabot |
| `chore` | Upkeep that fits nowhere else |

The scope is the part that changes, usually the module: `git`, `todos`, `summary`, `shelf`, `demo`,
`cli`, `window`, `icons`, `readme`. Leave it out when a commit covers the whole project.

- Write in the imperative, in lower case, without a full stop, and about what the user gets.
- Good: `feat(todos): find unticked boxes in Markdown`
- Not: `update todos.js`
- A change that breaks something for users gets a `!`, as in `feat(shelf)!: ...`, and a
  `BREAKING CHANGE:` line that says what to do.
- Small commits, each one working.

## Branches and pull requests

1. Branch from `main`: `feat/...`, `fix/...`, `docs/...`, `ci/...`.
2. Open a pull request. CI runs the tests on Windows, macOS and Linux.
3. Merge with a merge commit, not squash, so the small commits stay in the history.

## Release

1. Set the version in `package.json` and `package-lock.json` (`npm version --no-git-tag-version`), and
   give the changelog an entry with the same number and the date, such as `## 0.1.0 (2030-01-31)`.
2. Merge that, then push a tag such as `v0.1.0`. The release workflow checks that the three agree, tests,
   builds the installers and publishes them with that changelog entry.

Merging never publishes anything; only the tag does. To check that the installers build, run the
workflow by hand.
