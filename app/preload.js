'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('novrant', {
  mode: 'desktop',
  companies: () => ipcRenderer.invoke('companies'), templates: () => ipcRenderer.invoke('templates'), detect: (a) => ipcRenderer.invoke('detect', a), peek: (a) => ipcRenderer.invoke('peek', a),
  analyze: (a, onProgress) => { const h = (_e, s) => onProgress && onProgress(s); ipcRenderer.on('progress', h); return ipcRenderer.invoke('analyze', a).finally(() => ipcRenderer.removeListener('progress', h)); },
  getSettings: () => ipcRenderer.invoke('settings:get'), setSettings: (v) => ipcRenderer.invoke('settings:set', v),
  openFolder: (f) => ipcRenderer.invoke('open-folder', f), openFile: (f) => ipcRenderer.invoke('open-file', f), copy: (t) => ipcRenderer.invoke('copy', t),
  saveAs: (from, suggested) => ipcRenderer.invoke('save-as', { from, suggested }), pickFile: () => ipcRenderer.invoke('pick-file'),
});
