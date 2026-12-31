// The two bridges: the pages of the vault get what app/src/alone/shell.ts asks for, the connection page gets its own.
const { contextBridge, ipcRenderer } = require('electron');

const now = (name) => (...args) => ipcRenderer.sendSync('hyvault', name, args);
const later = (name) => (...args) => ipcRenderer.invoke('hyvault.setup', name, args);
const all = (how, names) => Object.fromEntries(names.map((name) => [name, how(name)]));

if (location.pathname === '/setup.html') contextBridge.exposeInMainWorld('setup', all(later, ['state', 'connect', 'disconnect', 'key', 'update', 'back']));
else contextBridge.exposeInMainWorld('hyvault', all(now, ['about', 'hold', 'forget', 'keep', 'kept', 'changed', 'colour', 'settings', 'ready', 'answer']));
