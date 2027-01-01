const fs = require('fs');
const path = require('path');
const childProcess = require('child_process');

// Read-only by construction: reading a project must never take a lock, prompt for a password, or run
// a command that the repo's own config names. `-c` outranks the repo's config.
const SAFE_CONFIG = [
  'core.quotepath=off',
  'core.fsmonitor=false',          // a command that `git status` would run
  // post-index-change could run when the index is refreshed. This is a file, so no hook can be in it,
  // and a full path, so nobody can take it for a folder in the project.
  `core.hooksPath=${process.execPath}`,
  'core.pager=cat',
  'diff.autoRefreshIndex=false',  // `git diff` writes the index even with optional locks off
  'color.ui=false',
  'log.showSignature=false',       // would start gpg.program
  'log.showRoot=true',             // otherwise the first commit has no numbers
  'protocol.allow=never',          // nothing here needs a remote
  'protocol.ext.allow=never',      // an ext:: URL is a command
  'safe.bareRepository=explicit',  // a cloned project can carry a whole bare repo, config and all
].flatMap((setting) => ['-c', setting]);

// Variables that would point git at some other repo than the folder it is run in, or change what
// the arguments mean.
const INHERITED = [
  'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_COMMON_DIR', 'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_NAMESPACE', 'GIT_PREFIX',
  'GIT_LITERAL_PATHSPECS', 'GIT_GLOB_PATHSPECS', 'GIT_NOGLOB_PATHSPECS', 'GIT_ICASE_PATHSPECS',
  'GIT_EXTERNAL_DIFF', 'GIT_DIFF_OPTS',
];

function gitEnv(cwd, base = process.env) {
  const env = { ...base };
  for (const name of INHERITED) delete env[name];
  return {
    ...env,
    GIT_OPTIONAL_LOCKS: '0',
    GIT_TERMINAL_PROMPT: '0',
    // A partial clone fetches missing objects on demand. The second line stops the same in git
    // older than 2.45: it outranks every protocol.* setting a repo could make.
    GIT_NO_LAZY_FETCH: '1',
    GIT_ALLOW_PROTOCOL: 'none',
    LC_ALL: 'C',
    // A folder whose .git is broken must not borrow the repo it sits in (the home folder is one).
    GIT_CEILING_DIRECTORIES: path.dirname(path.resolve(cwd)),
  };
}

// Windows looks for a bare `git` in the folder it is started in before it looks on the PATH, so a
// project with a git.exe in it would run that. There, git is always started by its full path.
function findGit({ platform = process.platform, env = process.env, exists = fs.existsSync } = {}) {
  if (platform !== 'win32') return 'git';
  const onPath = (env.PATH || env.Path || '').split(';').map((dir) => dir.trim().replace(/^"(.*)"$/, '$1'));
  // The usual place too: a git installed while the app was open is not on its PATH yet.
  const usual = env.ProgramFiles ? [path.win32.join(env.ProgramFiles, 'Git', 'cmd')] : [];
  return [...onPath, ...usual]
    .filter((dir) => /^([a-z]:[\\/]|\\\\)/i.test(dir))
    .map((dir) => path.win32.join(dir, 'git.exe'))
    .find((file) => exists(file)) || null;
}

// A user and password or token in a URL, as in https://me:ghp_x@github.com/me/shop. Recent git
// leaves them out of its messages, but older git, ssh and credential helpers do not all.
function redact(text) {
  return String(text).replace(/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/'"]*@/gi, '$1');
}

// Turns git's failures into short sentences for the window.
function explain(err, stderr) {
  if (err.code === 'ENOENT') return 'git is not installed';
  if (err.killed || err.signal) return 'git took too long';
  const text = redact(stderr || err.message || '');
  if (/dubious ownership/i.test(text)) return 'git refuses this folder: it belongs to another user (safe.directory)';
  // Newer git says the second for a .git file that points nowhere.
  if (/not a git repository|gitfile does not point to a valid repository/i.test(text)) return 'not a git repository';
  const line = text.split(/\r?\n/).find((l) => /^(fatal|error):/.test(l)) || text.split(/\r?\n/).find(Boolean) || 'git failed';
  return line.replace(/^(fatal|error):\s*/, '').trim().slice(0, 160);
}

const isAbort = (err) => err?.name === 'AbortError';

function createGit({ timeoutMs = 15_000, execFile = childProcess.execFile, bin = findGit() } = {}) {
  // Resolves with stdout. Rejects with a short message, the exit code and git's own stderr; with an
  // AbortError when `signal` fired.
  // `ok` lists exit codes that are answers rather than failures, like 1 from `git config --get`.
  // `onCut` makes too much output, or too little time, an answer as well: it is called, and what git
  // had printed by then is the result.
  function run(cwd, args, { ok = [], signal, timeout = timeoutMs, maxBuffer = 64 << 20, onCut } = {}) {
    return new Promise((resolve, reject) => {
      if (!bin) {
        reject(Object.assign(new Error('git is not installed'), { exitCode: 'ENOENT', stderr: '' }));
        return;
      }
      const options = { cwd, env: gitEnv(cwd), timeout, maxBuffer, signal, windowsHide: true, encoding: 'utf8' };
      execFile(bin, [...SAFE_CONFIG, ...args], options, (err, stdout, stderr) => {
        if (!err || ok.includes(err.code)) {
          resolve(stdout || '');
          return;
        }
        if (isAbort(err)) {
          reject(err);
          return;
        }
        const tooMuch = err.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER';
        if (onCut && (tooMuch || err.killed)) {
          onCut();
          resolve(stdout || '');
          return;
        }
        // A missing working folder is reported just like a missing program.
        const message = tooMuch ? 'git had too much to say'
          : err.code === 'ENOENT' && !fs.existsSync(cwd) ? 'the folder is not there any more'
            : explain(err, stderr);
        reject(Object.assign(new Error(message), { exitCode: err.code, stderr: String(stderr || '') }));
      });
    });
  }
  return { run };
}

module.exports = { createGit, gitEnv, findGit, explain, redact, isAbort };
