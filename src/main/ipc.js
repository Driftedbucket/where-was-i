const { fileURLToPath } = require('url');

function isPage(url, page) {
  try {
    return fileURLToPath(url.replace(/[?#].*$/, '')) === page;
  } catch {
    return false;
  }
}

// Only our own window's page may ask for anything. It can navigate nowhere else, so this is a
// second lock: should some other page or frame ever load, it gets no answers.
function isOurs(event, contents, page) {
  const frame = event.senderFrame;
  return Boolean(contents && event.sender === contents && frame && frame === contents.mainFrame && isPage(frame.url, page));
}

// What the window can ask, by the names preload.js uses. handle is ipcMain.handle, contents() the
// window's webContents, page the full path of its HTML file.
function registerIpc({ handle, session, contents, page }) {
  const routes = {
    'state:get': session.state,
    'project:choose': session.chooseProject,
    'project:dropped': session.openPath,
    'project:refresh': session.refresh,
    'project:close': session.closeProject,
    'book:open': session.openBook,
    'book:forget': session.forgetBook,
    'open:change': session.openChange,
    'open:todo': session.openTodo,
    'open:folder': session.openFolder,
    'open:editor': session.openEditor,
    'open:terminal': session.openTerminal,
    'summary:copy': session.copySummary,
  };
  for (const [channel, answer] of Object.entries(routes)) {
    handle(channel, (event, id) => {
      if (!isOurs(event, contents(), page)) throw new Error('where-was-i answers only its own window.');
      return answer(String(id ?? ''));
    });
  }
}

module.exports = { registerIpc, isOurs };
