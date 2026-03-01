import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { AppState, StartServerOptions } from '../shared/types';

contextBridge.exposeInMainWorld('hotdrop', {
  getState: (): Promise<AppState> => ipcRenderer.invoke('app:get-state'),
  listInterfaces: () => ipcRenderer.invoke('app:list-interfaces'),
  startServer: (options: StartServerOptions): Promise<AppState> => ipcRenderer.invoke('app:start-server', options),
  stopServer: (): Promise<AppState> => ipcRenderer.invoke('app:stop-server'),
  regenerateSession: (): Promise<AppState> => ipcRenderer.invoke('app:regenerate-session'),
  pauseTransfer: (): Promise<AppState> => ipcRenderer.invoke('app:pause-transfer'),
  clearTransfer: (): Promise<AppState> => ipcRenderer.invoke('app:clear-transfer'),
  cancelTransfer: (): Promise<AppState> => ipcRenderer.invoke('app:cancel-transfer'),
  selectOutgoingFile: (): Promise<AppState> => ipcRenderer.invoke('app:select-outgoing-file'),
  setDroppedFile: (file: File): Promise<AppState> => {
    const filePath = webUtils.getPathForFile(file);
    return ipcRenderer.invoke('app:set-outgoing-file-path', filePath);
  },
  setDroppedFiles: (files: File[]): Promise<AppState> => {
    const filePaths = files.map((file) => webUtils.getPathForFile(file)).filter(Boolean);
    return ipcRenderer.invoke('app:add-outgoing-file-paths', filePaths);
  },
  chooseReceiveFolder: (): Promise<AppState> => ipcRenderer.invoke('app:choose-receive-folder'),
  copyUrl: (ip?: string): Promise<AppState> => ipcRenderer.invoke('app:copy-url', ip),
  removeOutgoingFile: (fileId: string): Promise<AppState> => ipcRenderer.invoke('app:remove-outgoing-file', fileId),
  clearOutgoingQueue: (): Promise<AppState> => ipcRenderer.invoke('app:clear-outgoing-queue'),
  clearHistory: (): Promise<AppState> => ipcRenderer.invoke('app:clear-history'),
  clearMacCache: (): Promise<AppState> => ipcRenderer.invoke('app:clear-mac-cache'),
  toggleCompact: (): Promise<boolean> => ipcRenderer.invoke('window:toggle-compact'),
  onStateUpdate: (callback: (state: AppState) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: AppState) => callback(state);
    ipcRenderer.on('app:state-updated', listener);
    return () => ipcRenderer.removeListener('app:state-updated', listener);
  }
});
