import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('macPrivacyHelper', {
  dragStart: () => ipcRenderer.send('gugu-mac-privacy-helper:drag'),
  showInFinder: () => ipcRenderer.send('gugu-mac-privacy-helper:reveal'),
  close: () => ipcRenderer.send('gugu-mac-privacy-helper:close'),
})
