# Notes: decisions and why

- **Book theme.** [agent-peek](https://github.com/Driftedbucket/agent-peek) is an aquarium, [port-peek](https://github.com/Driftedbucket/port-peek) a harbour, [repo-radar](https://github.com/Driftedbucket/repo-radar) a radar and [disk-cleaner](https://github.com/Driftedbucket/disk-cleaner) an attic. "Where was I?" is what you say when you pick a book back up, so here projects are books, and the ribbon marks the page.
- **Stack.** Electron with plain HTML, CSS and JavaScript, no runtime dependencies, tests on Node's own runner. Same as the other four.
- **One project at a time.** repo-radar already says which repos need you. This one answers the next question: what was I doing in this one?
- **The summary uses no AI.** It is put together by rules from the data shown below it. So it works offline, costs nothing, sends no code anywhere, and says the same thing twice when nothing changed. It reads a little plainer for it.
- **The summary never claims more than the data shows.** A commit by someone else is not "yours", and a list that was cut off means "at least". A dull sentence is better than a wrong one, because you act on it.
- **Your commits are found by email address.** Names are spelled differently from one machine to the next. The address is the one git would use in that project now.
- **Read only, without exception.** Even `git status` refreshes the index and takes a lock by default, which would fight your editor or a commit you are making. That is switched off.
- **Never fetch.** It would need the network and your credentials. Ahead and behind are as fresh as your last fetch.
- **A repo's own programs are switched off.** People open projects they did not write. A repo's config can name commands for git to run on an ordinary `status` or `diff`, so opening one could otherwise run its code.
- **Your own filters are switched off too.** git-lfs is set up in your config, but takes commands from the repo's, and it writes to `.git`. So no filter runs, whoever set it up.
- **A repo that points at a network share is refused.** On Windows just looking there sends your sign-in. The places git follows are read as text first. [SECURITY.md](SECURITY.md) says what that leaves open.
- **"Pushed" needs proof.** An upstream can be deleted, never pushed to, or another local branch. Only a branch on a remote that git could count against is called pushed.
- **You were last here when you committed, not when you wrote it.** A rebase or an amend keeps the old author date, so the commit date counts. When somebody else put your commit in place, it is the author date.
- **Files are shown, never run.** A changed file can be a `.bat`, and the system's default program for that runs it. So a file goes to the editor, or is shown in its folder.
- **The window names things by id.** The main process looks the id up in its own state, so the window cannot open any path it likes. A folder dropped on the window is the one exception, and its path comes from Electron and not from the page.
- **A repo in the home folder does not count by accident.** Some people keep their dotfiles in one. Without this rule, every plain folder below it would open as that repo.
- **A failed part is a warning.** If the TODOs cannot be read, the commits are still worth seeing. Only a missing git or a folder without a repo stops everything.
- **Only the newest request counts.** A slow read of a big project must not replace one you opened after it.
- **Read again on focus, no timer.** You leave to edit and come back to look. Reading in between would be work nobody sees.
- **TODOs in changed files come first.** In an old project there can be hundreds. The ones in files you were in the middle of are most likely the ones you meant to do.
- **No tray.** You look at it when you come back to a project, not all day.
- **Small icons are drawn simpler.** At 16 and 24 pixels the light in the eyes and the writing on the page only blur the rest, so `scripts/render-icons.js` leaves out what the logo marks as `fine`.

## Known gaps

- **Only git.** A folder without it has no commits or changes to show, so it does not open.
- **Only the current branch.** Work on another branch, or in another worktree, is not mentioned.
- **The lists have an end.** At most 20 commits, 200 changed files and 200 TODOs are listed. The search for TODOs has a cap of its own; past it, the total means "at least".
- **Finding comments is a good guess.** The app does not parse every language, so a `TODO` in a string can be listed and one in an unusual kind of comment missed.
- **A file under a filter may show as changed.** With filters switched off, git compares the raw file. A git-lfs file whose date changed since the checkout shows as modified even when its content is the same.
- **A split index can get a new date.** In a repo that uses `core.splitIndex`, git sets the date of `.git/sharedindex.*` when it reads it. Its content stays the same.
- **When you edited something comes from the file's date.** A checkout, a sync or a tool that rewrites files makes them look recently edited.
- **Commits with another email address are not counted as yours**, even when you made them.
- **Cloud-only files can be downloaded.** Reading a file that OneDrive or iCloud keeps online fetches it.
- **The installers are not signed**, and there is no release yet.
