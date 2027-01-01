const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { base } = require('./helpers/repos');
const { createGit, gitEnv, findGit, redact, isAbort } = require('../src/core/git');

function fakeExec(result) {
  const calls = [];
  const execFile = (file, args, options, cb) => {
    calls.push({ file, args, options });
    setImmediate(() => cb(result.err || null, result.stdout || '', result.stderr || ''));
  };
  return { execFile, calls };
}
const failing = (props, extra = {}) => fakeExec({ err: Object.assign(new Error('Command failed'), props), ...extra }).execFile;

test('runs git without a shell, read-only and without prompts', async () => {
  const fake = fakeExec({ stdout: 'ok' });
  const git = createGit({ execFile: fake.execFile, bin: 'git', timeoutMs: 1234 });
  assert.equal(await git.run('/code/shop', ['status']), 'ok');
  const [call] = fake.calls;
  assert.equal(call.file, 'git');
  assert.deepEqual(call.args.slice(-1), ['status']);
  for (const setting of ['core.fsmonitor=false', 'log.showSignature=false', `core.hooksPath=${process.execPath}`]) {
    assert.ok(call.args.includes(setting), setting);
  }
  assert.equal(call.options.timeout, 1234);
  assert.equal(call.options.shell, undefined);
  const { env } = call.options;
  assert.equal(env.GIT_OPTIONAL_LOCKS, '0');
  assert.equal(env.GIT_TERMINAL_PROMPT, '0');
  assert.equal(env.GIT_NO_LAZY_FETCH, '1');
  assert.equal(env.GIT_ALLOW_PROTOCOL, 'none');
  assert.equal(env.LC_ALL, 'C');
});

test('ignores a GIT_DIR inherited from the parent process', () => {
  const env = gitEnv('/code/shop', { PATH: 'x', GIT_DIR: '/elsewhere/.git', GIT_WORK_TREE: '/elsewhere' });
  assert.equal(env.GIT_DIR, undefined);
  assert.equal(env.GIT_WORK_TREE, undefined);
  assert.equal(env.PATH, 'x');
  assert.equal(env.GIT_CEILING_DIRECTORIES, path.dirname(path.resolve('/code/shop')));
});

test('failures become short messages', async () => {
  const cases = [
    [{ code: 128 }, "fatal: detected dubious ownership in repository at 'C:/x'\nTo add an exception...", /safe\.directory/],
    [{ code: 128 }, 'fatal: not a git repository (or any of the parent directories): .git', /^not a git repository$/],
    [{ killed: true, signal: 'SIGTERM' }, '', /^git took too long$/],
    [{ code: 'ENOENT' }, '', /^git is not installed$/],
    [{ code: 128 }, 'warning: x\nfatal: bad object HEAD', /^bad object HEAD$/],
  ];
  for (const [err, stderr, expected] of cases) {
    const git = createGit({ execFile: failing(err, { stderr }), bin: 'git' });
    await assert.rejects(git.run(os.tmpdir(), ['status']), (e) => expected.test(e.message) && e.stderr === stderr);
  }
});

test('a folder that is gone is not mistaken for a missing git', async () => {
  await assert.rejects(createGit().run(path.join(base, 'gone'), ['status']), /the folder is not there any more/);
  await assert.rejects(createGit({ bin: null }).run(base, ['status']), /git is not installed/);
});

test('exit codes marked ok resolve with the output', async () => {
  const git = createGit({ execFile: failing({ code: 1 }), bin: 'git' });
  assert.equal(await git.run('/x', ['config', '--get', 'nope'], { ok: [1] }), '');
});

test('too much output is a failure, or an answer that was cut short', async () => {
  const git = createGit();
  await assert.rejects(git.run(base, ['help', '-a'], { maxBuffer: 50 }), /too much to say/);
  let cut = false;
  const text = await git.run(base, ['help', '-a'], { maxBuffer: 50, onCut: () => { cut = true; } });
  assert.equal(cut, true);
  assert.ok(text.length > 0 && text.length <= 50, String(text.length));
});

test('a run stops when its signal fires', async () => {
  const stop = new AbortController();
  const running = createGit().run(base, ['help', '-a'], { signal: stop.signal });
  stop.abort();
  await assert.rejects(running, isAbort);
});

test('tokens in URLs are left out of messages', () => {
  assert.equal(redact('cannot read https://me:ghp_x@github.com/me/shop'), 'cannot read https://github.com/me/shop');
});

test('on Windows git is looked up on the PATH, never in the project', () => {
  const env = { PATH: '.;tools;"C:\\Git\\cmd";D:\\bin', ProgramFiles: 'C:\\Program Files' };
  const find = (there) => findGit({ platform: 'win32', env, exists: (file) => there.includes(file) });
  assert.equal(find(['git.exe', 'tools\\git.exe', 'D:\\bin\\git.exe', 'C:\\Git\\cmd\\git.exe']), 'C:\\Git\\cmd\\git.exe');
  assert.equal(find(['C:\\Program Files\\Git\\cmd\\git.exe']), 'C:\\Program Files\\Git\\cmd\\git.exe');
  assert.equal(find(['tools\\git.exe']), null);
  assert.equal(findGit({ platform: 'linux' }), 'git');
});

test('a git.exe inside the project is not started', { skip: process.platform !== 'win32' }, async () => {
  // Some shells set this, and it hides the danger.
  delete process.env.NoDefaultCurrentDirectoryInExePath;
  const dir = path.join(base, 'planted');
  fs.mkdirSync(dir);
  fs.copyFileSync(path.join(process.env.SystemRoot, 'System32', 'whoami.exe'), path.join(dir, 'git.exe'));
  await assert.rejects(createGit({ bin: 'git' }).run(dir, ['--version']), 'a bare name should have found the planted one');
  assert.match(await createGit().run(dir, ['--version']), /^git version/);
});
