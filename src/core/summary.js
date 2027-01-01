// The one paragraph you read on coming back. Pure: a briefing in, plain text out.
//
// Each sentence comes from a function of its own that returns '' when there is nothing to say. They
// say only what the briefing shows: a part that could not be read is left out, not called empty.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
  'November', 'December'];
const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

// Words

const number = (n) => NUMBERS[n] ?? n.toLocaleString('en-US');
const plural = (n, one, many = `${one}s`) => `${number(n)} ${n === 1 ? one : many}`;
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const sentence = (text) => (text ? `${capital(text)}.` : '');
const list = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);
const oneLine = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();

// Cut at a word, so that no half words are left.
function trim(text, max) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.–—-]+$/, '')}…`;
}

const quote = (text, max = 72) => `“${trim(oneLine(text), max).replace(/[“”"]/g, "'").replace(/\.$/, '')}”`;

// A long path is known by its end.
function pathName(file) {
  const text = oneLine(file);
  return text.length <= 60 ? text : `…/${trim(text.split('/').filter(Boolean).at(-1), 58)}`;
}

// Time, in the reader's own time zone

const midnight = (ms) => new Date(ms).setHours(0, 0, 0, 0);
// Rounded, because a day on which the clocks change is not 24 hours long.
const daysBetween = (from, to) => Math.round((midnight(to) - midnight(from)) / DAY);

function partOfDay(hour) {
  if (hour < 5) return 'night';
  if (hour < 12) return 'morning';
  return hour < 18 ? 'afternoon' : 'evening';
}

function dateOf(ms, now) {
  const date = new Date(ms);
  // "22 December" is clear enough in January.
  const year = Math.abs(now - ms) < 300 * DAY ? '' : ` ${date.getFullYear()}`;
  return `${date.getDate()} ${MONTHS[date.getMonth()]}${year}`;
}

// The day alone: "today", "yesterday", "on Tuesday", "on 3 December".
function dayOf(ms, now) {
  const days = daysBetween(ms, now);
  if (days === 0) return 'today';
  if (days === 1) return 'yesterday';
  return days > 1 && days < 7 ? `on ${DAYS[new Date(ms).getDay()]}` : `on ${dateOf(ms, now)}`;
}

function longAgo(days) {
  if (days < 11) return 'about a week ago';
  if (days < 46) return `about ${number(Math.round(days / 7))} weeks ago`;
  if (days < 335) return `about ${number(Math.round(days / 30.4))} months ago`;
  if (days < 400) return 'about a year ago';
  return days < 700 ? 'over a year ago' : `about ${number(Math.round(days / 365))} years ago`;
}

// The closer, the finer: "a few minutes ago", "yesterday evening", "on Tuesday evening".
function whenOf(ms, now) {
  const ago = now - ms;
  const days = daysBetween(ms, now);
  const part = partOfDay(new Date(ms).getHours());
  if (days < 0) return `on ${dateOf(ms, now)}`; // a clock was wrong; say what the file says
  if (ago < 2 * MINUTE) return 'just now';
  if (ago < 10 * MINUTE) return 'a few minutes ago';
  if (ago < HOUR) return 'less than an hour ago';
  if (days === 0) {
    if (part === 'night') return 'early this morning';
    return partOfDay(new Date(now).getHours()) === part ? `earlier this ${part}` : `this ${part}`;
  }
  if (days === 1) return part === 'night' ? 'in the early hours of yesterday' : `yesterday ${part}`;
  if (days < 7) {
    const day = DAYS[new Date(ms).getDay()];
    return part === 'night' ? `in the early hours of ${day}` : `on ${day} ${part}`;
  }
  return `${longAgo(days)}, on ${dateOf(ms, now)}`;
}

// What is in the briefing

// Warnings start with the name of the part that failed (see briefing.js).
const unread = (b, part) => (b.warnings || []).some((w) => w.startsWith(part));
// git counts no files for a merge, which tells "Merge a into b" from "Merge the two forms".
// A merge can have a conventional subject too: `feat(cart): merge the vouchers`.
function isMerge(commit) {
  const { text } = readSubject(commit.subject);
  return /^Merge (branch|branches|pull request|remote-tracking|tag|commit)\b/.test(text)
    || (commit.files === 0 && /^Merge\b/.test(text));
}

// `feat(cart)!: keep the voucher (#12)` -> { type: 'feat', scope: 'cart', text: 'Keep the voucher' }
const CONVENTIONAL = /^(feat|fix|docs|test|tests|refactor|perf|style|build|ci|chore|revert|wip)(?:\(([^)]*)\))?!?:\s+(.+)$/i;

function readSubject(subject) {
  const plain = oneLine(subject).replace(/\s*\(#\d+\)$/, '');
  const m = CONVENTIONAL.exec(plain);
  const text = (m ? m[3] : plain).replace(/\.$/, '');
  // `parseCart` and `cart.js` keep the letter they start with.
  const isWord = /^[a-z]+(?:[\s,:'’-]|$)/.test(text);
  return { type: m ? m[1].toLowerCase() : null, scope: m?.[2]?.trim() || null, text: isWord ? capital(text) : text };
}

const quoteSubject = (commit) => {
  const { text } = readSubject(commit.subject);
  return text ? quote(text) : 'one without a message';
};

// The deepest folder that holds more than half of the paths; null when there is none.
function mostlyIn(folders) {
  const counts = new Map();
  for (const folder of folders) {
    const parts = folder ? folder.split('/') : [];
    parts.forEach((_, i) => {
      const at = parts.slice(0, i + 1).join('/');
      counts.set(at, (counts.get(at) || 0) + 1);
    });
  }
  const most = [...counts].filter(([, n]) => n > folders.length / 2).map(([at]) => at);
  return most.sort((a, b) => b.length - a.length)[0] || null;
}

// The value more than half of the commits share, and whether all do.
function shared(values) {
  const counts = new Map();
  for (const v of values) if (v) counts.set(v, (counts.get(v) || 0) + 1);
  const [value, n] = [...counts].sort((a, b) => b[1] - a[1])[0] || [];
  return n > values.length / 2 ? { value, all: n === values.length } : null;
}

// Your latest run of work: at most five commits, none more than a week before the last one.
// Merges bring in other work, so they count only when there is nothing else.
function latestWork(commits) {
  const mine = commits.filter((c) => c.mine);
  const own = mine.filter((c) => !isMerge(c));
  const pool = own.length ? own : mine;
  return pool.filter((c) => pool[0].date - c.date <= 7 * DAY).slice(0, 5);
}

const SHORT = new Set(['ui', 'ux', 'api', 'ci', 'cli', 'db', 'css', 'html', 'sql', 'http', 'pdf', 'i18n', 'a11y', 'seo']);

// What a run of commits was about, from conventional scopes and types: "about the cart".
function topicOf(commits, area) {
  const read = commits.map((c) => readSubject(c.subject));
  const scope = shared(read.map((r) => r.scope));
  const mostly = (s) => (s.all ? '' : 'mostly ');
  // A scope that is a path, a list or the name of the folder adds nothing or reads badly.
  if (scope && /^[a-z][a-z0-9 -]*$/i.test(scope.value) && area?.split('/').at(-1).toLowerCase() !== scope.value.toLowerCase()) {
    const word = SHORT.has(scope.value.toLowerCase()) ? scope.value.toUpperCase() : scope.value;
    return `${mostly(scope)}about the ${word}`;
  }
  const type = shared(read.map((r) => r.type));
  if (type?.value === 'fix') return type.all ? 'all fixes' : 'mostly fixes';
  // "About the docs, mostly in docs" says it twice.
  if (type && area?.split('/').some((folder) => folder.startsWith(type.value.replace(/s$/, '')))) return '';
  if (type?.value === 'docs') return `${mostly(type)}about the docs`;
  if (type?.value === 'test') return `${mostly(type)}about the tests`;
  return '';
}

// Sentences

function whereSentences(b, now) {
  const empty = b.commits.length === 0 && !unread(b, 'Commits');
  const branch = b.branch && trim(oneLine(b.branch), 60);
  if (b.lastTouched != null) {
    const when = whenOf(b.lastTouched, now);
    // "on 3 December, on main" reads badly.
    const on = !branch ? '' : / \d/.test(when) ? `, and left it on ${branch}` : `, on ${branch}`;
    // Halfway through a rebase there is never a branch, and the next sentence tells why.
    const loose = b.detached && !b.operation ? ', with no branch checked out' : '';
    return [`You were last here ${when}${on}${loose}.`, empty ? 'There are no commits yet.' : ''];
  }
  if (empty) return [`${b.name} ${branch ? `is on ${branch} and ` : ''}has no commits yet.`];
  if (!b.commits.length) return [branch ? `You are on ${branch}.` : ''];
  // Git has no address for you here, so nobody can say whose the commits are.
  if (b.identity === false) {
    return [branch ? `You are on ${branch}.` : 'You have no branch checked out.',
      unread(b, 'The config') ? '' : 'Git has no email address for you here, so there is no telling which commits are yours.'];
  }
  const place = branch ? ` on ${branch}` : '';
  // The list stops at 20. A shorter one is all there is.
  const which = b.commits.length < 20 ? 'None of the commits' : `None of the last ${b.commits.length} commits`;
  return [b.commits.length === 1 ? `The only commit${place} is not in your name.` : `${which}${place} are in your name.`];
}

function operationSentence(b) {
  const { conflicted, files } = b.changes;
  const first = files.find((f) => f.status === 'U');
  const only = conflicted === 1 && first ? pathName(first.path) : null;
  if (!b.operation) {
    if (!conflicted) return '';
    return sentence(`${plural(conflicted, 'file')} still ${conflicted === 1 ? 'has' : 'have'} conflicts to solve${only ? `: ${only}` : ''}`);
  }
  if (b.operation === 'bisect') return 'A bisect is still going on.';
  const rest = conflicted ? `, with ${only || plural(conflicted, 'file')} still in conflict`
    // A patch that did not fit leaves no conflict behind, and is still not applied.
    : unread(b, 'Open changes') || b.operation === 'am' ? '' : ', with no conflicts left to solve';
  return `${b.operation === 'am' ? 'A series of patches (git am) is half applied' : `A ${b.operation} is half done`}${rest}.`;
}

function peopleOf(commits) {
  const names = [...new Set(commits.map((c) => trim(oneLine(c.author), 40)).filter(Boolean))];
  if (!names.length) return 'someone else';
  return names.length <= 3 ? list(names) : `${names[0]}, ${names[1]} and ${number(names.length - 2)} others`;
}

function commitSentence(b, now) {
  if (!b.commits.length) return '';
  const work = latestWork(b.commits);
  if (!work.length) {
    const [last] = b.commits;
    const day = dayOf(last.date, now);
    return `${b.commits.length === 1 && b.lastTouched == null && b.identity !== false ? 'It' : 'The latest commit'} is ${quoteSubject(last)}, `
      + `by ${peopleOf([last])}${day.startsWith('on ') ? '' : ','} ${day}.`;
  }
  const [last] = work;
  const area = mostlyIn(work.map((c) => c.area));
  // The day is told when it is another one than in the first sentence. "From", because after a rebase it
  // is the day it was written, not the day it was committed.
  const day = b.lastTouched != null && daysBetween(last.date, b.lastTouched) > 0 ? ` from ${dayOf(last.date, now).replace(/^on /, '')}` : '';
  const newer = b.commits.slice(0, b.commits.indexOf(last)).filter((c) => !c.mine);
  const after = !newer.length ? ''
    : newer.length === 1 ? `; a newer one is by ${peopleOf(newer)}`
      : `; ${number(newer.length)} newer ones are by ${peopleOf(newer)}`;
  if (work.length === 1) {
    const where = area ? `, ${last.files === 1 ? '' : 'mostly '}in ${pathName(area)}` : '';
    return `Your last commit${day && `,${day},`} was ${quoteSubject(last)}${where}${after}.`;
  }
  const topic = topicOf(work, area);
  // With nothing in common to tell, the one before says more than a count.
  if (!topic && !area) return `Your last commit${day && `,${day},`} was ${quoteSubject(last)}, and before it came ${quoteSubject(work[1])}${after}.`;
  const what = topic && area ? `were ${topic}, ${topic.startsWith('mostly') ? 'largely' : 'mostly'} in ${pathName(area)}, ending`
    : topic ? `were ${topic}, ending` : `were mostly in ${pathName(area)}, ending`;
  return `Your last ${number(work.length)} commits ${what} with ${quoteSubject(last)}${day}${after}.`;
}

// Conflicts have had their own sentence, so they are not counted again.
const openCount = (b) => b.changes.total - b.changes.conflicted;
// Files that programs write. Nobody remembers a lock file as what they were working on.
const GENERATED = /(^|[/.-])(lock|lockb|lock\.json|lock\.yaml|log|class|pyc|o|obj|map)$/i;
// Halfway through a merge or a rebase it was git that wrote the files last.
const lastEdited = (b) => (b.operation && b.operation !== 'bisect' ? null
  : b.changes.files.find((f) => f.modified != null && f.status !== 'U' && !f.path.endsWith('/') && !GENERATED.test(f.path)) || null);

function changesSentence(b) {
  const { changes } = b;
  const open = openCount(b);
  if (open <= 0) return '';
  const files = changes.files.filter((f) => f.status !== 'U');
  const fresh = files.length >= open ? files.filter((f) => f.status === '?' || f.status === 'A').length : changes.untracked;
  const staged = Math.min(changes.staged, open);
  const partly = files.filter((f) => f.partly).length;
  const other = changes.conflicted ? 'other ' : '';
  if (open === 1 && files.length) {
    const [file] = files;
    const kind = { '?': 'the new file', A: 'the new file', D: 'the removal of', R: 'the renamed file' }[file.status] || 'the change to';
    // A removal after staging an edit: what is staged is not the removal.
    const how = !staged || (file.partly && file.status === 'D') ? '' : file.partly ? 'only partly staged, and ' : 'staged but ';
    return sentence(`${kind} ${pathName(file.path)} is ${how}not committed yet`);
  }
  const some = [
    staged && staged < open
      ? `${number(staged)} of them ${partly === staged ? 'partly ' : ''}staged${partly && partly < staged ? ` (${number(partly)} only partly)` : ''}`
      : partly && partly < open ? `${number(partly)} only partly` : '',
    fresh && fresh < open ? `${number(fresh)} ${staged && staged < open ? '' : 'of them '}new` : '',
  ].filter(Boolean);
  const last = lastEdited(b);
  const subject = `${number(open)} ${other}${fresh === open ? 'new ' : ''}${open === 1 ? 'file' : 'files'}`;
  return sentence(`${subject} ${open === 1 ? 'is' : 'are'} ${staged !== open ? '' : partly === open ? 'partly staged and ' : 'staged but '}not committed yet`
    + `${some.length ? `, ${list(some)}` : ''}${last ? `; you last edited ${pathName(last.path)}` : ''}`);
}

// How the branch stands to the one it tracks. Without commits there is nothing to compare.
function upstreamParts(b) {
  if (!b.commits.length || !b.upstream) return [];
  const name = trim(oneLine(b.upstream), 60);
  if (b.upstreamState === 'gone') return [`there is no ${name} to push to, as of your last fetch`];
  const { ahead, behind } = b;
  const own = b.upstreamState === 'remote' && b.upstream.endsWith(`/${b.branch}`);
  if (ahead && behind) return [`the branch is ${plural(ahead, 'commit')} ahead of ${name} and ${number(behind)} behind`];
  // "Not pushed" would be wrong for a branch that follows another: it can be on the remote as itself.
  if (ahead) return [own ? `${plural(ahead, 'commit')} ${ahead === 1 ? 'is' : 'are'} not pushed yet` : `the branch is ${plural(ahead, 'commit')} ahead of ${name}`];
  if (behind) return [own ? `${plural(behind, 'commit')} ${behind === 1 ? 'is' : 'are'} waiting to be pulled` : `the branch is ${plural(behind, 'commit')} behind ${name}`];
  return [];
}

// What git itself is holding on to: commits to push or to pull, and stashes.
function syncSentence(b) {
  const clean = b.changes.total === 0 && !b.operation && !unread(b, 'Open changes');
  const parts = upstreamParts(b);
  if (b.stashes) parts.push(`${plural(b.stashes, 'stash', 'stashes')} ${b.stashes === 1 ? 'is' : 'are'} waiting`);
  if (!clean) return sentence(list(parts));
  if (!b.commits.length) return b.lastTouched == null && !unread(b, 'Commits') ? 'There is nothing to commit either.' : '';
  // Only a branch on a remote can have your commits, and only when git could count against it.
  const done = `everything is committed${b.upstreamState === 'remote' && b.ahead === 0 ? ' and pushed' : ''}`;
  if (parts.length) return sentence(`${done}, but ${list(parts)}`);
  return b.todos.total || unread(b, 'TODOs') ? sentence(done) : `Nothing is left open: ${done}.`;
}

const NOUNS = { TASK: 'unticked box', HACK: 'HACK note', XXX: 'XXX note', BUG: 'BUG note' };

function nextSentence(b) {
  const [todo] = b.todos.items;
  // Half a merge or a conflict is what comes next, and that has been said.
  if (!todo || b.operation || b.changes.conflicted) return '';
  const noun = NOUNS[todo.tag] || todo.tag;
  const note = todo.text ? `: ${quote(todo.text, 90)}` : '';
  if (todo.changed) {
    const here = openCount(b) > 1 && lastEdited(b)?.path === todo.file;
    return `Next up may be the ${noun} ${here ? 'there, on' : `in ${pathName(todo.file)},`} line ${todo.line}${note}.`;
  }
  const { total, capped, items } = b.todos;
  const where = `in ${pathName(todo.file)}, line ${todo.line}`;
  if (total === 1) return `The only ${noun} in the project is ${where}${note}.`;
  const nouns = items.every((t) => t.tag === 'TASK') ? 'unticked boxes' : 'TODOs';
  const such = todo.text ? `${quote(todo.text, 90)} ${where}` : `the one ${where}`;
  return `If you are looking for what is next, there are ${capped ? 'at least ' : ''}${number(total)} ${nouns}, such as ${such}.`;
}

function summarise(briefing, { now = Date.now() } = {}) {
  return [
    ...whereSentences(briefing, now),
    operationSentence(briefing),
    commitSentence(briefing, now),
    changesSentence(briefing),
    syncSentence(briefing),
    nextSentence(briefing),
  ].filter(Boolean).slice(0, 5).join(' ');
}

module.exports = { summarise, mostlyIn, readSubject };
