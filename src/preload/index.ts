import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { CTabBridge, MenuCommand } from '../shared/ipc';

const bridge: CTabBridge = {
  platform: process.platform,
  openFile: (kind) => ipcRenderer.invoke('file:open', kind),
  readFile: (path) => ipcRenderer.invoke('file:read', path),
  saveFile: (req) => ipcRenderer.invoke('file:save', req),
  printToPdf: (options, suggestedName) => ipcRenderer.invoke('file:pdf', options, suggestedName),
  print: (options) => ipcRenderer.invoke('file:print', options),
  setDirty: (dirty, title) => ipcRenderer.send('app:dirty', dirty, title),
  closeNow: () => ipcRenderer.send('app:close-now'),
  writeAutosave: (json) => ipcRenderer.invoke('autosave:write', json),
  readAutosave: () => ipcRenderer.invoke('autosave:read'),
  getRecentFiles: () => ipcRenderer.invoke('recent:get'),
  addRecentFile: (path) => ipcRenderer.invoke('recent:add', path),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (s) => ipcRenderer.invoke('settings:set', s),
  onMenu: (cb) => {
    const listener = (_e: unknown, cmd: MenuCommand, arg?: unknown) => cb(cmd, arg);
    ipcRenderer.on('menu', listener);
    return () => ipcRenderer.removeListener('menu', listener);
  },
  pathForFile: (file) => webUtils.getPathForFile(file),
  nativeEdit: (cmd) => ipcRenderer.send('edit:native', cmd),
};

contextBridge.exposeInMainWorld('ctab', bridge);
