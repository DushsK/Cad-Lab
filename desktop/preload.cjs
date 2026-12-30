const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('cadDesktop', {
  isDesktop: true,
  version: '7.4.0',
  openFile: () => ipcRenderer.invoke('cad:open-file'),
  saveFile: (opts) => ipcRenderer.invoke('cad:save-file', opts),
  printToPdf: (opts) => ipcRenderer.invoke('cad:print-pdf', opts),
  nativeInfo: () => ipcRenderer.invoke('cad:native-info'),
  autosaveLoad: () => ipcRenderer.invoke('cad:autosave-load'),
  autosaveSave: (content) => ipcRenderer.invoke('cad:autosave-save', content),
  aiRequest: (opts) => ipcRenderer.invoke('ai:request', opts),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  downloadAndInstallUpdate: () => ipcRenderer.invoke('update:download-install'),
  openReleasePage: (url) => ipcRenderer.invoke('update:open-release', url),
  onUpdateProgress: (cb) => {
    const handler = (_ev, data) => cb(data)
    ipcRenderer.on('update:progress', handler)
    return () => ipcRenderer.removeListener('update:progress', handler)
  },
  minimize: () => ipcRenderer.invoke('win:minimize'),
  maximize: () => ipcRenderer.invoke('win:maximize'),
  close: () => ipcRenderer.invoke('win:close'),
})
