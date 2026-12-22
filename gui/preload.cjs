const { contextBridge, ipcRenderer } = require('electron');

// The renderer only sees this narrow API: one invoke() per main-process handler and task events.
contextBridge.exposeInMainWorld('rf', {
  invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),
  onTask: (fn) => {
    ipcRenderer.on('task:start', (_e, p) => fn('start', p));
    ipcRenderer.on('task:line', (_e, p) => fn('line', p));
    ipcRenderer.on('task:end', (_e, p) => fn('end', p));
  },
  onChat: (fn) => ipcRenderer.on('chat:event', (_e, p) => fn(p)),
  onBot: (fn) => ipcRenderer.on('bot:changed', (_e, p) => fn(p)),
  onLongLog: (fn) => ipcRenderer.on('long:chatLog', (_e, p) => fn(p)),
});
