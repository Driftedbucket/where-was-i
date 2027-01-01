const fs = require('fs');
const os = require('os');
const path = require('path');
const { createGit } = require('./git');
const { refuseShares } = require('./guard');

// One spelling for one folder, so that a project has one id: links, short names and, on Windows,
// letter case are resolved. Some virtual drives cannot be asked; their paths stay as given.
function realPath(folder) {
  try {
    return fs.realpathSync.native(folder);
  } catch {
    return path.resolve(folder);
  }
}

// A file that was dropped or named on the command line stands for the folder it is in.
function folderOf(target) {
  let stat;
  try {
    stat = fs.statSync(target);
  } catch {
    throw new Error('That folder is not there any more.');
  }
  return realPath(stat.isDirectory() ? target : path.dirname(target));
}

// The folder itself and those above it. Stops below the home folder, unless that is what was
// opened: many people keep their dotfiles in a repo there, and a plain folder is not part of it.
function* upFrom(start, home) {
  for (let dir = start; ; dir = path.dirname(dir)) {
    if (dir === home && dir !== start) return;
    yield dir;
    if (dir === path.dirname(dir)) return;
  }
}

// Without following it, in case it is a link to another computer.
function hasDotGit(dir) {
  return fs.lstatSync(path.join(dir, '.git'), { throwIfNoEntry: false }) !== undefined;
}

// The root of the repo that `folder` is in. Throws an Error with a message for the window.
async function locate(folder, { home = os.homedir(), git = createGit() } = {}) {
  const start = folderOf(folder);
  const name = path.basename(start) || start;
  let failure = null;
  for (const dir of upFrom(start, home && realPath(home))) {
    if (!hasDotGit(dir)) continue;
    refuseShares(dir);
    try {
      const top = (await git.run(dir, ['rev-parse', '--show-toplevel'])).replace(/\r?\n$/, '');
      // core.worktree can name any folder on the disk as the repo's files.
      if (realPath(top) === dir) return dir;
      failure = `${name} keeps its files in another folder.`;
    } catch (err) {
      if (err.exitCode === 'ENOENT') throw new Error('git is not installed.');
      // A .git that is no repo is passed over, as git itself does. Anything else is worth telling.
      if (err.message !== 'not a git repository') failure = `${name} could not be opened: ${err.message}`;
    }
    if (failure) throw new Error(failure);
  }
  throw new Error(`${name} is not a git project yet.`);
}

module.exports = { locate };
