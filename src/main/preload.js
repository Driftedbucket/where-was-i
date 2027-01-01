const { contextBridge, ipcRenderer, webUtils } = require('electron');

// Everything is named by id, and only strings cross. The main process looks the id up in its own
// state, so the window can never point at a path of its choosing. See docs/CONTRACT.md.
const ask = (channel) => () => ipcRenderer.invoke(channel);
const askAbout = (channel) => (id) => ipcRenderer.invoke(channel, String(id));

// The one path that comes from the window. It is read here from a real dropped file; a File made
// up by a script has none.
function droppedPath(file) {
  try {
    return webUtils.getPathForFile(file);
  } catch {
    return '';
  }
}

contextBridge.exposeInMainWorld('whereWasI', {
  getState: ask('state:get'),
  onState(cb) {
    const listener = (_event, state) => cb(state);
    ipcRenderer.on('state', listener);
    return () => { ipcRenderer.removeListener('state', listener); };
  },
  chooseProject: ask('project:choose'),
  openDropped: (file) => ipcRenderer.invoke('project:dropped', droppedPath(file)),
  openBook: askAbout('book:open'),
  forgetBook: askAbout('book:forget'),
  refresh: ask('project:refresh'),
  closeProject: ask('project:close'),
  openChange: askAbout('open:change'),
  openTodo: askAbout('open:todo'),
  openFolder: ask('open:folder'),
  openEditor: ask('open:editor'),
  openTerminal: ask('open:terminal'),
  copySummary: ask('summary:copy'),
});
