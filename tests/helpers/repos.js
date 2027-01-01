const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Builds real repos for tests, cut off from the machine's own git config. The code under test runs
// in this process, so it is cut off the same way.
const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'where-was-i-')));
process.on('exit', () => {
  // On Windows a git that was just stopped can hold its folder a moment longer.
  try {
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  } catch (err) {
    console.error(`left ${base} behind: ${err.message}`); // the tests themselves are done
  }
});
const emptyConfig = path.join(base, 'gitconfig');
fs.writeFileSync(emptyConfig, '');
process.env.GIT_CONFIG_GLOBAL = emptyConfig;
process.env.GIT_CONFIG_NOSYSTEM = '1';
for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete process.env[name];

const ME = { name: 'Me', email: 'me@example.com' };
const ANA = { name: 'Ana', email: 'ana@example.com' };

// `date` is a Date or ms, for commits made in the past. `as` is who makes them.
function git(cwd, args, { date, as } = {}) {
  const env = { ...process.env };
  if (as) Object.assign(env, { GIT_AUTHOR_NAME: as.name, GIT_AUTHOR_EMAIL: as.email });
  if (date != null) {
    const stamp = `${Math.floor(new Date(date).getTime() / 1000)} +0000`;
    Object.assign(env, { GIT_AUTHOR_DATE: stamp, GIT_COMMITTER_DATE: stamp });
  }
  return execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function write(dir, file, text = 'x\n') {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), text);
}

// The identity goes into the repo's config file by hand: one git start less for each setting.
function makeRepo(name, { user = ME } = {}) {
  const dir = path.join(base, name);
  fs.mkdirSync(dir, { recursive: true });
  git(dir, ['init', '-q', '-b', 'main']);
  const who = user ? `[user]\n\tname = ${user.name}\n\temail = ${user.email}\n` : '';
  fs.appendFileSync(path.join(dir, '.git', 'config'), `[commit]\n\tgpgsign = false\n[core]\n\tautocrlf = false\n${who}`);
  return dir;
}

// Writes the files given as { path: text } and commits everything.
function commit(dir, message, files = {}, opts) {
  for (const [file, text] of Object.entries(files)) write(dir, file, text);
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '--allow-empty', '-m', message], opts);
}

// Sets when a file was last edited.
function touch(dir, file, when) {
  const date = new Date(when);
  fs.utimesSync(path.join(dir, file), date, date);
}

module.exports = { base, git, write, makeRepo, commit, touch, ME, ANA };
