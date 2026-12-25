/**
 * Markdown Twin - preload script
 *
 * Renderer processes are sandboxed by default (Electron 20+), which means this
 * preload may only require('electron'). Node built-ins such as `path`/`fs` are
 * not available here. Requiring them throws before `contextBridge` runs, which
 * leaves `window.electronAPI` undefined in the renderer and makes every file
 * operation (Open / Save / Save As / Export) silently do nothing.
 *
 * Markdown <-> HTML conversion is handled in the renderer by the vendored
 * marked/turndown scripts loaded from src/index.html.
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  // File and Window API
  openFile: () => ipcRenderer.invoke('dialog:open-file'),
  saveFile: (data) => ipcRenderer.invoke('file:save', data),
  saveFileAs: (data) => ipcRenderer.invoke('file:save-as', data),
  exportHtml: (data) => ipcRenderer.invoke('file:export-html', data),
  confirmDiscard: (data) => ipcRenderer.invoke('app:confirm-discard', data),
  setTitle: (data) => ipcRenderer.invoke('app:set-title', data),
  setDirtyState: (data) => ipcRenderer.send('app:dirty-state', data),
  registerFileAssociation: () => ipcRenderer.invoke('app:register-association'),

  // Close-time save handshake (main process asks the renderer to save)
  onSaveForClose: (callback) => ipcRenderer.on('app:save-for-close', (e, id) => callback(id)),
  reportCloseSave: (id, success) => ipcRenderer.send('app:save-for-close-result', { id, success }),

  // Menu / system event callbacks
  onFileLoaded: (callback) => ipcRenderer.on('file:loaded', (e, val) => callback(val)),
  onMenuNewFile: (callback) => ipcRenderer.on('menu:new-file', () => callback()),
  onMenuSave: (callback) => ipcRenderer.on('menu:save', () => callback()),
  onMenuSaveAs: (callback) => ipcRenderer.on('menu:save-as', () => callback()),
  onMenuExportHtml: (callback) => ipcRenderer.on('menu:export-html', () => callback()),
  onMenuViewMode: (callback) => ipcRenderer.on('menu:view-mode', (e, mode) => callback(mode)),
  onMenuToggleSyncScroll: (callback) => ipcRenderer.on('menu:toggle-sync-scroll', () => callback()),
  onMenuToggleTheme: (callback) => ipcRenderer.on('menu:toggle-theme', () => callback()),
  onMenuShowShortcuts: (callback) => ipcRenderer.on('menu:show-shortcuts', () => callback())
});
