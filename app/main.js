'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage, clipboard } = require('electron');
const path = require('path'); const fs = require('fs'); const os = require('os');
const svc = require('./service');

let win; const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const readSettings = () => { try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch { return {}; } };
const writeSettings = (s) => { fs.mkdirSync(path.dirname(settingsFile()), { recursive: true }); fs.writeFileSync(settingsFile(), JSON.stringify(s)); };
const outRoot = () => path.join(app.getPath('documents'), 'Novrant');

function createWindow() {
  win = new BrowserWindow({ width: 1280, height: 860, minWidth: 1020, minHeight: 700, backgroundColor: '#3b3f8f', title: 'Novrant ATS Studio', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false } });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
}
app.whenReady().then(() => { createWindow(); app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); }); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

ipcMain.handle('companies', () => svc.companies());
ipcMain.handle('detect', (_e, a) => svc.detect(a));
ipcMain.handle('peek', (_e, a) => svc.peek(a));
ipcMain.handle('analyze', async (e, a) => svc.run(a, outRoot(), (s) => e.sender.send('progress', s)));
ipcMain.handle('settings:get', () => { const s = readSettings(); let key = ''; try { if (s.key && safeStorage.isEncryptionAvailable()) key = safeStorage.decryptString(Buffer.from(s.key, 'base64')); } catch {} return { hasKey: !!key, apiKey: key, model: s.model || 'claude-sonnet-5-5', encrypted: safeStorage.isEncryptionAvailable() }; });
ipcMain.handle('settings:set', (_e, v) => { const s = readSettings(); if ('apiKey' in v) { if (v.apiKey && safeStorage.isEncryptionAvailable()) s.key = safeStorage.encryptString(v.apiKey).toString('base64'); else delete s.key; } if (v.model) s.model = v.model; writeSettings(s); return true; });
ipcMain.handle('open-folder', (_e, f) => { shell.showItemInFolder(f); return true; });
ipcMain.handle('open-file', (_e, f) => shell.openPath(f));
ipcMain.handle('copy', (_e, t) => { clipboard.writeText(t); return true; });
ipcMain.handle('save-as', async (_e, { from, suggested }) => { const r = await dialog.showSaveDialog(win, { defaultPath: suggested }); if (r.canceled) return false; fs.copyFileSync(from, r.filePath); return r.filePath; });
ipcMain.handle('pick-file', async () => { const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Resume', extensions: ['pdf', 'docx', 'txt'] }] }); if (r.canceled) return null; const f = r.filePaths[0]; return { name: path.basename(f), b64: fs.readFileSync(f).toString('base64') }; });
