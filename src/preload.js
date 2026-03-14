const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('onTopAPI', {
  getWindowState: () => ipcRenderer.invoke('window:get-state'),
  setPlayerAlwaysOnTop: (enabled) => ipcRenderer.invoke('window:set-player-always-on-top', enabled),
  setPlayerBorderless: (enabled) => ipcRenderer.invoke('window:set-player-borderless', enabled),
  setLastUrl: (url) => ipcRenderer.invoke('window:set-last-url', url),
  openDrmPlayer: (url) => ipcRenderer.invoke('drm:open-player', url),
  resetDrmProfiles: () => ipcRenderer.invoke('drm:reset-profiles')
});
