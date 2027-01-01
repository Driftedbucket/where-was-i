const path = require('path');

// The folder in `where-was-i [folder]`, made absolute against the folder the command was typed in,
// or null. An unpackaged start is `electron <app> [folder]`, so there the first name is the app.
function folderFrom(argv, { packaged, cwd, platform = process.platform }) {
  const names = argv.slice(1).filter((arg) => arg && !arg.startsWith('-'));
  const given = names[packaged ? 0 : 1];
  if (!given) return null;
  if (platform !== 'win32') return path.posix.resolve(cwd, given);
  // Windows reads "C:\code\" as C:\code" because the backslash escapes the closing quote.
  return path.win32.resolve(cwd, given.replace(/"$/, '\\'));
}

module.exports = { folderFrom };
