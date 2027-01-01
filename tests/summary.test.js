const test = require('node:test');
const assert = require('node:assert');
const { summarise, mostlyIn, readSubject } = require('../src/core/summary');

// Local times, so that the words for them are the same in every time zone.
const at = (month, day, hour = 12, minute = 0, year = 2024) => new Date(year, month - 1, day, hour, minute).getTime();
const NOW = at(12, 19, 10); // a Thursday
const TUESDAY = at(12, 17, 20);

const mine = (subject, props) => ({ hash: 'h', short: 'h', subject, author: 'Me', mine: true, date: TUESDAY, files: 2, added: 1, removed: 1, area: null, ...props });
const theirs = (subject, author = 'Ana', props) => mine(subject, { author, mine: false, ...props });
const NO_UPSTREAM = { upstream: null, upstreamState: null, ahead: null, behind: null };
const file = (path, props) => ({ id: 'c', path, status: 'M', staged: false, added: 1, removed: 1, modified: TUESDAY, ...props });
const todo = (props) => ({ id: 't', tag: 'TODO', text: 'apply the voucher before tax', file: 'src/cart.js', line: 88, changed: true, ...props });

function changes(files, counts) {
  const count = (test_) => files.filter(test_).length;
  return {
    staged: count((f) => f.staged), unstaged: count((f) => !f.staged && !'U?'.includes(f.status)),
    untracked: count((f) => f.status === '?'), conflicted: count((f) => f.status === 'U'), total: files.length, files, ...counts,
  };
}

function say({ files = [], counts, todos = [], total = todos.length, capped = false, ...props } = {}, now = NOW) {
  const briefing = {
    id: 'x', root: '/code/shop', name: 'shop', remote: null, branch: 'main', detached: false, upstream: 'origin/main',
    upstreamState: 'remote', ahead: 0, behind: 0, identity: true, stashes: 0, operation: null, commits: [mine('Add the cart')], lastTouched: TUESDAY,
    changes: changes(files, counts), todos: { total, capped, items: todos }, warnings: [], ...props,
  };
  const text = summarise(briefing, { now });
  // What holds for every summary.
  assert.doesNotMatch(text, /undefined|null|NaN|\s\s|\.\.|,,| ,| \./, text);
  const sentences = text.match(/[.!?]”?(?=\s+[A-Z0-9]|$)/g) || [];
  assert.ok(sentences.length >= 2 && sentences.length <= 6, `${sentences.length}: ${text}`);
  return text;
}

test('a busy project, whole', () => {
  const text = say({
    branch: 'feat/cart',
    upstream: 'origin/feat/cart',
    commits: [mine('fix(cart): keep the voucher after a refresh (#31)', { area: 'src/cart' }), mine('feat(cart): vouchers', { area: 'src/cart' }),
      mine('feat(cart): a cart', { area: 'src/cart/ui' })],
    files: [file('src/cart.js'), file('src/tax.js', { staged: true }), file('a.js'), file('b.js')],
    todos: [todo()],
    ahead: 2,
  });
  assert.equal(text, 'You were last here on Tuesday evening, on feat/cart. Your last three commits were mostly in src/cart, '
    + 'ending with “Keep the voucher after a refresh”. Four files are not committed yet, one of them staged; you last edited '
    + 'src/cart.js. Two commits are not pushed yet. Next up may be the TODO there, on line 88: “apply the voucher before tax”.');
});

test('nothing open at all', () => {
  assert.equal(say(), 'You were last here on Tuesday evening, on main. Your last commit was “Add the cart”. '
    + 'Nothing is left open: everything is committed and pushed.');
  // Without an upstream there is no telling what is pushed.
  assert.match(say(NO_UPSTREAM), /everything is committed\.$/);
});

test('when you were last here', () => {
  const cases = [
    [NOW - 30_000, 'just now, on main.'],
    [NOW - 5 * 60_000, 'a few minutes ago, on main.'],
    [NOW - 40 * 60_000, 'less than an hour ago, on main.'],
    [at(12, 19, 8), 'earlier this morning, on main.'],
    [at(12, 19, 2), 'early this morning, on main.'],
    [at(12, 18, 23), 'yesterday evening, on main.'],
    [at(12, 18, 3), 'in the early hours of yesterday, on main.'],
    [at(12, 16, 14), 'on Monday afternoon, on main.'],
    [at(12, 14, 1), 'in the early hours of Saturday, on main.'],
    [at(12, 12, 9), 'about a week ago, on 12 December, and left it on main.'],
    [at(11, 28), 'about three weeks ago, on 28 November, and left it on main.'],
    [at(9, 1), 'about four months ago, on 1 September, and left it on main.'],
    [at(12, 20, 12, 0, 2023), 'about a year ago, on 20 December 2023, and left it on main.'],
    [at(9, 1, 12, 0, 2023), 'over a year ago, on 1 September 2023, and left it on main.'],
    [at(12, 1, 12, 0, 2021), 'about three years ago, on 1 December 2021, and left it on main.'],
    [at(12, 24), 'on 24 December, and left it on main.'], // a clock that was ahead
  ];
  for (const [lastTouched, expected] of cases) {
    const text = say({ lastTouched, commits: [mine('x', { date: lastTouched })] });
    assert.ok(text.startsWith(`You were last here ${expected}`), `${expected} <- ${text}`);
  }
  assert.match(say({ lastTouched: at(12, 19, 13) }, at(12, 19, 20)), /here this afternoon, on main/);
});

test('a project without commits', () => {
  assert.equal(say({ commits: [], lastTouched: null, ...NO_UPSTREAM }),
    'shop is on main and has no commits yet. There is nothing to commit either.');
  assert.equal(say({ commits: [], ...NO_UPSTREAM, files: [file('a.js', { status: '?' }), file('b.js', { status: '?' })] }),
    'You were last here on Tuesday evening, on main. There are no commits yet. Two new files are not committed yet; you last edited a.js.');
});

test('commits by others are not yours', () => {
  const only = say({ commits: [theirs('feat: a shop'), theirs('init', 'Bo')], lastTouched: null });
  assert.equal(only, 'None of the commits on main are in your name. The latest commit is “A shop”, by Ana on Tuesday. '
    + 'Nothing is left open: everything is committed and pushed.');
  assert.match(say({ commits: Array(20).fill(theirs('x')), lastTouched: null }), /^None of the last 20 commits on main are in your name\./);
  assert.match(say({ commits: [theirs('x')], lastTouched: null }), /^The only commit on main is not in your name\. It is “X”, by Ana on Tuesday\./);
  assert.match(say({ commits: [theirs('x', 'Ana', { date: NOW })], lastTouched: null }), /by Ana, today\./);
  const edited = say({ commits: [theirs('feat: a shop')], files: [file('a.js')] });
  assert.match(edited, /^You were last here .* The latest commit is “A shop”, by Ana on Tuesday\./);
  assert.doesNotMatch(edited, /Your last/);
});

test('newer commits by others come after your own', () => {
  const two = say({ commits: [theirs('b', 'Bo'), theirs('a'), mine('feat: cart'), theirs('z', 'Zoe')] });
  assert.match(two, /Your last commit was “Cart”; two newer ones are by Bo and Ana\./);
  assert.match(say({ commits: [theirs('b'), mine('feat: cart')] }), /“Cart”; a newer one is by Ana\./);
  const crowd = say({ commits: ['A', 'B', 'C', 'D', 'E'].map((who) => theirs('x', who)).concat(mine('y')) });
  assert.match(crowd, /five newer ones are by A, B and three others\./);
});

test('what the commits were about', () => {
  const about = (...subjects) => say({ commits: subjects.map((s) => mine(s, { area: 'src' })) });
  assert.match(about('fix(cart): a', 'feat(cart): b'), /two commits were about the cart, mostly in src, ending with “A”/);
  assert.match(about('fix(ui): a', 'feat(ui): b', 'chore: c'), /three commits were mostly about the UI, largely in src, ending/);
  assert.match(about('fix(src): a', 'feat(src): b'), /two commits were mostly in src, ending/);
  assert.match(about('fix: a', 'fix(x): b'), /were all fixes, mostly in src/);
  assert.match(about('docs: a', 'docs: b'), /were about the docs/);
  const inDocs = say({ commits: [mine('docs: a', { area: 'docs' }), mine('docs: b', { area: 'docs' })] });
  assert.match(inDocs, /two commits were mostly in docs, ending/);
  assert.match(about('feat: a', 'chore: b'), /two commits were mostly in src, ending/);
  assert.match(say({ commits: [mine('feat: a'), mine('Odd one')] }), /Your last commit was “A”, and before it came “Odd one”\./);
  assert.match(say({ commits: [mine('a', { files: 1, area: 'src' })] }), /was “A”, in src\./);
  assert.match(say({ commits: [mine('a', { area: undefined })] }), /was “A”\./);
});

test('only the latest run of work is summed up', () => {
  const old = mine('old', { date: at(11, 1) });
  assert.match(say({ commits: [mine('new'), old, old] }), /Your last commit was “New”\./);
  assert.match(say({ commits: Array(9).fill(mine('a', { area: 'src' })) }), /Your last five commits/);
  // The commit is older than the last edit, so it gets a day of its own.
  assert.match(say({ commits: [old], files: [file('a.js')] }), /Your last commit, from 1 November, was “Old”\./);
});

test('merges are left out, unless they are all there is', () => {
  assert.match(say({ commits: [mine("Merge branch 'main' into x"), mine('feat: cart')] }), /Your last commit was “Cart”/);
  assert.match(say({ commits: [mine('Merge the two halves', { files: 0 }), mine('feat: cart')] }), /Your last commit was “Cart”/);
  assert.match(say({ commits: [mine('feat(cart): merge the vouchers', { files: 0 }), mine('feat: cart')] }), /Your last commit was “Cart”/);
  assert.match(say({ commits: [mine('Merge the two forms'), mine('cart')] }), /was “Merge the two forms”, and before/);
  assert.match(say({ commits: [mine("Merge branch 'main'")] }), /was “Merge branch 'main'”/);
});

test('subjects read naturally', () => {
  const text = (s) => readSubject(s).text;
  assert.equal(text('feat(cart)!: keep it (#12)'), 'Keep it');
  assert.equal(text('fix: cart.js loses items.'), 'cart.js loses items');
  assert.equal(text('fix: parseCart throws'), 'parseCart throws');
  assert.equal(text('Note: not a type'), 'Note: not a type');
  const long = say({ commits: [mine(`feat: ${'many words '.repeat(20)}`)] });
  assert.match(long, /“Many words (?:many words )+many…”|“Many words (?:many words ?)+…”/);
  assert.match(say({ commits: [mine('say "hi" to “you”')] }), /“Say 'hi' to 'you'”/);
  assert.match(say({ commits: [mine('')] }), /Your last commit was one without a message\./);
});

test('open changes, one and many', () => {
  const open = (files, props) => say({ files, ...props });
  assert.match(open([file('a.js')]), /The change to a\.js is not committed yet\./);
  assert.match(open([file('a.js', { status: '?' })]), /The new file a\.js is not committed yet\./);
  assert.match(open([file('a.js', { status: 'D', staged: true, modified: null })]), /The removal of a\.js is staged but not committed yet\./);
  assert.match(open([file('a.js', { staged: true }), file('b.js', { staged: true })]), /Two files are staged but not committed yet; you last edited a\.js\./);
  assert.match(open([file('a.js', { staged: true }), file('b.js', { status: '?' }), file('c.js')]),
    /Three files are not committed yet, one of them staged and one new; you/);
  assert.match(open([file('a.js', { status: '?' }), file('c.js')]), /Two files are not committed yet, one of them new; you/);
  // Nothing to name: deleted files have no edit time, and a lock file is no one's work.
  const gone = { status: 'D', modified: null };
  assert.match(open([file('package-lock.json'), file('a.js', gone), file('b.js', gone)]), /Three files are not committed yet\.$/);
  // More files than are listed.
  assert.match(open([file('a.js')], { counts: { total: 1200, unstaged: 1200 } }), /1,200 files are not committed yet; you last edited a\.js\./);
});

test('something left half done', () => {
  const merge = say({ operation: 'merge', files: [file('src/cart.js', { status: 'U' }), file('b.js', { staged: true })], todos: [todo()] });
  assert.equal(merge, 'You were last here on Tuesday evening, on main. A merge is half done, with src/cart.js still in conflict. '
    + 'Your last commit was “Add the cart”. The change to b.js is staged but not committed yet.');
  const many = say({ operation: 'cherry-pick', files: [1, 2, 3].map((n) => file(`${n}.js`, { status: 'U' })) });
  assert.match(many, /A cherry-pick is half done, with three files still in conflict\./);
  assert.doesNotMatch(many, /committed/);
  const rebase = say({ operation: 'rebase', branch: null, detached: true, ...NO_UPSTREAM });
  assert.match(rebase, /^You were last here on Tuesday evening\. A rebase is half done, with no conflicts left to solve\./);
  assert.doesNotMatch(rebase, /branch checked out|Nothing is left/);
  const am = say({ operation: 'am' });
  assert.match(am, /A series of patches \(git am\) is half applied\. Your last/);
  assert.match(say({ operation: 'bisect', branch: null, detached: true }), /A bisect is still going on\./);
});

test('conflicts without a merge, as after a stash', () => {
  const one = say({ files: [file('Src/a.js', { status: 'U' })], stashes: 1, todos: [todo()] });
  assert.match(one, /One file still has conflicts to solve: Src\/a\.js\./);
  assert.match(one, /One stash is waiting\./);
  assert.doesNotMatch(one, /Next up/);
  const two = say({ files: [file('a.js', { status: 'U' }), file('b.js', { status: 'U' }), file('c.js'), file('d.js')] });
  assert.match(two, /Two files still have conflicts to solve\. .*Two other files are not committed yet; you last edited c\.js\./);
});

test('a detached HEAD', () => {
  assert.match(say({ branch: null, detached: true, ...NO_UPSTREAM }), /^You were last here on Tuesday evening, with no branch checked out\./);
});

test('only what is on a remote is called pushed', () => {
  const gone = { upstreamState: 'gone', ahead: null, behind: null };
  assert.match(say(gone), /Everything is committed, but there is no origin\/main to push to, as of your last fetch\.$/);
  assert.match(say({ ...gone, files: [file('a.js')] }), /There is no origin\/main to push to, as of your last fetch\.$/);
  const local = { branch: 'feat', upstream: 'main', upstreamState: 'local' };
  assert.match(say(local), /everything is committed\.$/);
  assert.match(say({ ...local, ahead: 1 }), /but the branch is one commit ahead of main\.$/);
  const other = { branch: 'feat' };
  assert.match(say({ ...other, ahead: 2 }), /but the branch is two commits ahead of origin\/main\.$/);
  assert.match(say({ ...other, behind: 1 }), /and pushed, but the branch is one commit behind origin\/main\.$/);
});

test('without an address nobody is told whose the commits are', () => {
  const nobody = { identity: false, commits: [theirs('feat: a shop'), theirs('x')] };
  assert.equal(say({ ...nobody, lastTouched: null }), 'You are on main. Git has no email address for you here, so there is no telling '
    + 'which commits are yours. The latest commit is “A shop”, by Ana on Tuesday. Nothing is left open: everything is committed and pushed.');
  assert.doesNotMatch(say({ ...nobody, files: [file('a.js')] }), /your name|Your last/);
});

test('files that are only partly staged', () => {
  const half = { staged: true, partly: true };
  const open = (...files) => say({ files });
  assert.match(open(file('a.js', half)), /The change to a\.js is only partly staged, and not committed yet\./);
  assert.match(open(file('a.js', { ...half, status: 'D', modified: null })), /The removal of a\.js is not committed yet\./);
  assert.match(open(file('a.js', half), file('b.js')), /Two files are not committed yet, one of them partly staged; you/);
  assert.match(open(file('a.js', half), file('b.js', { staged: true }), file('c.js')), /not committed yet, two of them staged and one only partly; you/);
  assert.match(open(file('a.js', half), file('b.js', half)), /Two files are partly staged and not committed yet; you/);
  assert.match(open(file('a.js', half), file('b.js', { staged: true })), /Two files are staged but not committed yet, one only partly; you/);
});

test('commits to push and to pull, and stashes', () => {
  assert.match(say({ ahead: 1 }), /Everything is committed, but one commit is not pushed yet\./);
  assert.match(say({ behind: 3 }), /Everything is committed and pushed, but three commits are waiting to be pulled\./);
  assert.match(say({ ahead: 1, behind: 14, stashes: 2 }),
    /but the branch is one commit ahead of origin\/main and 14 behind and two stashes are waiting\./);
  assert.match(say({ files: [file('a.js')], stashes: 1, ahead: 2 }), /Two commits are not pushed yet and one stash is waiting\./);
});

test('what to pick up next', () => {
  const far = { changed: false };
  assert.match(say({ files: [file('a.js')], todos: [todo({ tag: 'FIXME' })] }), /Next up may be the FIXME in src\/cart\.js, line 88: “apply/);
  assert.match(say({ files: [file('a.md'), file('b')], todos: [todo({ tag: 'TASK', file: 'a.md', line: 3, text: 'ship it.' })] }),
    /Next up may be the unticked box there, on line 3: “ship it”\.$/);
  assert.match(say({ todos: [todo(far)] }), /The only TODO in the project is in src\/cart\.js, line 88: “apply the voucher before tax”\.$/);
  assert.match(say({ todos: [todo(far)], total: 31 }), /there are 31 TODOs, such as “apply the voucher before tax” in src\/cart\.js, line 88\.$/);
  assert.match(say({ todos: [todo({ ...far, text: '' })], total: 5000, capped: true }), /at least 5,000 TODOs, such as the one in src/);
  assert.match(say({ todos: [todo({ ...far, tag: 'TASK' }), todo({ ...far, tag: 'TASK' })] }), /there are two unticked boxes, such as/);
  assert.match(say({ todos: [todo({ ...far, tag: 'HACK', text: '' })] }), /The only HACK note in the project is in src\/cart\.js, line 88\.$/);
});

test('a part that could not be read is not called empty', () => {
  const blind = say({ commits: [], branch: null, ...NO_UPSTREAM, warnings: ['Commits could not be read: x', 'Open changes could not be read: x'], todos: [todo({ changed: false })] });
  assert.doesNotMatch(blind, /no commits|committed|nothing|Nothing/);
  assert.match(say({ warnings: ['TODOs could not be read: x'] }), /Everything is committed and pushed\.$/);
});

test('long and odd names stay short and on one line', () => {
  const long = `${'deep/'.repeat(30)}file name.js`;
  assert.match(say({ files: [file(long)] }), /The change to …\/file name\.js is/);
  assert.match(say({ files: [file('a\nb.js')] }), /The change to a b\.js is/);
});

test('the folder most paths are in', () => {
  assert.equal(mostlyIn(['src/cart', 'src/cart/ui', 'docs']), 'src/cart');
  assert.equal(mostlyIn(['src/a', 'src/b']), 'src');
  assert.equal(mostlyIn(['src', null]), null);
  assert.equal(mostlyIn([]), null);
});
