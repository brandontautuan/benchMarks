const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pulseAPI', {
  getSnapshot: () => ipcRenderer.invoke('monitor:get-snapshot'),
  onUpdate: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('monitor:update', handler);
    return () => ipcRenderer.removeListener('monitor:update', handler);
  },
  runBenchmarks: () => ipcRenderer.invoke('benchmark:run'),
  onBenchmarkProgress: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('benchmark:progress', handler);
    return () => ipcRenderer.removeListener('benchmark:progress', handler);
  },
  onBenchmarkRequest: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('benchmark:request', handler);
    return () => ipcRenderer.removeListener('benchmark:request', handler);
  },
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setLaunchAtLogin: (enabled) => ipcRenderer.invoke('settings:launch-at-login', enabled),
  quitApp: () => ipcRenderer.send('app:quit'),
  showWindow: () => ipcRenderer.send('app:show'),
});
