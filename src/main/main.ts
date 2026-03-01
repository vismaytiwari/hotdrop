import path from 'node:path';
import os from 'node:os';
import fsp from 'node:fs/promises';
import { app, BrowserWindow, clipboard, dialog, ipcMain, powerSaveBlocker } from 'electron';
import QRCode from 'qrcode';
import { enumerateLocalIPv4Interfaces, pickDefaultIp } from '../server/network';
import { buildSelectedFile, HotDropServer } from '../server/transferServer';
import type {
  AppState,
  CacheSummary,
  LocalInterface,
  LogEntry,
  OutgoingQueueItem,
  PublicFileMetadata,
  SelectedFile,
  StartServerOptions,
  TransferHistoryEntry,
  TransferSnapshot
} from '../shared/types';

const DEFAULT_PORT = 8787;
const DEFAULT_PASSWORD = process.env.HOTDROP_PASSWORD || 'hotdrop';
const DEFAULT_CHUNK_SIZE = 32 * 1024 * 1024;
const DEFAULT_MAX_UPLOAD_SIZE = 5 * 1024 * 1024 * 1024;
const DEFAULT_IDLE_TIMEOUT_MS = 14 * 24 * 60 * 60 * 1000;
const MAX_HISTORY_ITEMS = 500;

let mainWindow: BrowserWindow | null = null;
let isCompact = false;
const FULL_SIZE  = { width: 1280, height: 800 };
const COMPACT_SIZE = { width: 460,  height: 520 };
let server: HotDropServer | null = null;
let selectedFiles: SelectedFile[] = [];
let localInterfaces: LocalInterface[] = enumerateLocalIPv4Interfaces();
let selectedIp = pickDefaultIp(localInterfaces);
let port = DEFAULT_PORT;
let password = DEFAULT_PASSWORD;
let receiveFolder = '';
let chunkSize = DEFAULT_CHUNK_SIZE;
let maxUploadSize = DEFAULT_MAX_UPLOAD_SIZE;
let encryptionEnabled = false;
let qrDataUrl = '';
let powerBlockerId: number | null = null;
let logs: LogEntry[] = [];
let history: TransferHistoryEntry[] = [];

function defaultReceiveFolder(): string {
  return path.join(os.homedir(), 'Movies', 'HotDrop');
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: FULL_SIZE.width,
    height: FULL_SIZE.height,
    minWidth: FULL_SIZE.width,
    minHeight: FULL_SIZE.height,
    maxWidth: FULL_SIZE.width,
    maxHeight: FULL_SIZE.height,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    show: false,
    backgroundColor: '#08080f',
    titleBarStyle: 'hiddenInset',
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
    broadcastState();
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

async function startServer(options: StartServerOptions): Promise<AppState> {
  if (server) {
    await stopServer('Restarting session.');
  }

  selectedIp = options.selectedIp || selectedIp;
  port = normalizePort(options.port);
  password = options.password || DEFAULT_PASSWORD;
  receiveFolder = options.receiveFolder || receiveFolder;
  maxUploadSize = normalizeMaxUploadSize(options.maxUploadSize);
  encryptionEnabled = Boolean(options.encryptionEnabled);

  server = new HotDropServer(
    {
      selectedIp,
      port,
      password,
      receiveFolder,
      chunkSize,
      maxUploadSize,
      encryptionEnabled
    },
    () => selectedFiles
  );

  server.on('log', (entry: { level: LogEntry['level']; message: string }) => addLog(entry.level, entry.message));
  server.on('state-changed', () => broadcastState());
  server.on('transfer-finished', (snapshot: TransferSnapshot) => addHistoryFromTransfer(snapshot));
  server.on('download-complete', (download: { fileId: string; fileName: string }) => {
    removeOutgoingFile(download.fileId);
    addLog('info', `Removed ${download.fileName} from the Mac download queue.`);
  });
  server.on('stopped', () => {
    releasePowerBlocker();
    qrDataUrl = '';
    broadcastState();
  });

  await server.start();
  qrDataUrl = await QRCode.toDataURL(server.serverUrl, {
    margin: 1,
    width: 520,
    color: {
      dark: '#111820',
      light: '#ffffff'
    }
  });
  ensurePowerBlocker();
  addLog('success', `Session started on ${selectedIp}:${port}.`);
  broadcastState();
  return collectState();
}

async function stopServer(reason = 'Server stopped from Mac app.'): Promise<AppState> {
  if (server) {
    const stopping = server;
    server = null;
    await stopping.stop(reason);
  }
  qrDataUrl = '';
  releasePowerBlocker();
  broadcastState();
  return collectState();
}

async function regenerateSession(): Promise<AppState> {
  if (!server) {
    return startDefaultSession();
  }

  return startServer({
    selectedIp,
    port,
    password,
    receiveFolder,
    chunkSize,
    maxUploadSize,
    encryptionEnabled
  });
}

async function startDefaultSession(): Promise<AppState> {
  try {
    return await startServer({
      selectedIp,
      port,
      password,
      receiveFolder,
      chunkSize,
      maxUploadSize,
      encryptionEnabled
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not start HotDrop session.';
    addLog('error', message);
    broadcastState();
    return collectState();
  }
}

async function chooseOutgoingFile(): Promise<AppState> {
  if (!mainWindow) {
    return collectState();
  }

  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Add files to send',
    properties: ['openFile', 'multiSelections']
  });

  if (!result.canceled && result.filePaths.length > 0) {
    await addOutgoingFilePaths(result.filePaths);
  }
  return collectState();
}

async function setOutgoingFilePath(filePath: string): Promise<AppState> {
  return addOutgoingFilePaths([filePath]);
}

async function addOutgoingFilePaths(filePaths: string[]): Promise<AppState> {
  const added: SelectedFile[] = [];
  for (const filePath of filePaths) {
    const file = await buildSelectedFile(filePath);
    if (!selectedFiles.some((item) => item.path === file.path)) {
      added.push(file);
    }
  }
  selectedFiles = [...selectedFiles, ...added];
  server?.setOutgoingFiles(() => selectedFiles);
  if (added.length === 1) {
    addLog('info', `Queued ${added[0].name} for Android download.`);
  } else if (added.length > 1) {
    addLog('info', `Queued ${added.length} files for Android download.`);
  }
  broadcastState();
  return collectState();
}

async function chooseReceiveFolder(): Promise<AppState> {
  if (!mainWindow) {
    return collectState();
  }

  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Choose receive folder',
    defaultPath: receiveFolder,
    properties: ['openDirectory', 'createDirectory']
  });

  if (!result.canceled && result.filePaths[0]) {
    receiveFolder = result.filePaths[0];
    server?.setReceiveFolder(receiveFolder);
    addLog('info', `Receive folder set to ${receiveFolder}.`);
    broadcastState();
  }
  return collectState();
}

function copyServerUrl(ip?: string): AppState {
  const state = buildStateSync();
  if (state.serverUrl) {
    let url = state.serverUrl;
    if (ip) {
      try { const u = new URL(url); u.hostname = ip; url = u.toString(); } catch {}
    }
    clipboard.writeText(url);
    addLog('success', 'Transfer URL copied.');
  }
  return buildStateSync();
}

async function cancelTransfer(): Promise<AppState> {
  if (server) {
    const direction = server.getRuntimeState().transfer.direction;
    const canceled = await server.cancelActiveTransfer();
    if (!canceled) {
      addLog('info', 'No active transfer to cancel.');
    } else if (direction === 'download') {
      selectedFiles = selectedFiles.slice(1);
      server.setOutgoingFiles(() => selectedFiles);
    }
  }
  broadcastState();
  return collectState();
}

async function pauseTransfer(): Promise<AppState> {
  if (server) {
    const paused = await server.pauseActiveTransfer();
    if (!paused) {
      addLog('info', 'No Android upload to pause.');
    }
  }
  broadcastState();
  return collectState();
}

async function clearTransfer(): Promise<AppState> {
  if (server) {
    const cleared = server.clearTransferSnapshot();
    if (!cleared) {
      addLog('info', 'No finished transfer to clear.');
    }
  }
  broadcastState();
  return collectState();
}

function refreshInterfaces(): LocalInterface[] {
  localInterfaces = enumerateLocalIPv4Interfaces();
  if (!localInterfaces.some((item) => item.address === selectedIp)) {
    selectedIp = pickDefaultIp(localInterfaces);
  }
  broadcastState();
  return localInterfaces;
}

async function collectState(): Promise<AppState> {
  return buildStateSync();
}

function buildStateSync(): AppState {
  const runtime = server?.getRuntimeState();
  const selectedInterface = localInterfaces.find((item) => item.address === selectedIp);
  const warning = selectedInterface?.warning || '';
  const outgoingQueue = buildOutgoingQueue();

  return {
    appName: 'HotDrop',
    status: runtime?.status ?? 'stopped',
    selectedIp,
    port,
    mode: 'Local Hotspot Mode',
    serverUrl: runtime?.serverUrl ?? '',
    qrDataUrl,
    sessionToken: runtime?.sessionToken ?? '',
    passwordEnabled: Boolean(password),
    encryptionEnabled: runtime?.encryptionEnabled ?? false,
    encryptionAvailable: runtime?.encryptionAvailable ?? false,
    encryptionNote:
      runtime?.encryptionNote ??
      'Optional encryption is disabled in this MVP: Android browsers over plain LAN HTTP cannot reliably decrypt and save 10GB files without buffering or HTTPS/native storage support.',
    idleTimeoutMs: server?.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS,
    idleRemainingMs: runtime?.idleRemainingMs ?? 0,
    receiveFolder,
    chunkSize,
    maxUploadSize,
    outgoingFile: outgoingQueue[0] ?? null,
    outgoingQueue,
    transfer: runtime?.transfer ?? {
      active: false,
      direction: null,
      phase: 'idle',
      fileName: '',
      fileSize: 0,
      transferredBytes: 0,
      percentage: 0,
      speedBytesPerSecond: 0,
      etaSeconds: null,
      resumable: false,
      clientIp: '',
      rangeInfo: '',
      route: '',
      startedAt: null,
      updatedAt: null
    },
    connectedClientIp: runtime?.connectedClientIp ?? '',
    localInterfaces,
    logs,
    history,
    cacheSummary: server?.getCacheSummary() ?? emptyCacheSummary(),
    warning
  };
}

function stripPath(file: SelectedFile): PublicFileMetadata {
  const { path: _path, ...publicFile } = file;
  return publicFile;
}

function buildOutgoingQueue(): OutgoingQueueItem[] {
  return selectedFiles.map((file, index) => ({
    ...stripPath(file),
    queueIndex: index
  }));
}

function removeOutgoingFile(fileId: string): void {
  selectedFiles = selectedFiles.filter((file) => file.id !== fileId);
  server?.setOutgoingFiles(() => selectedFiles);
  broadcastState();
}

async function removeOutgoingFileFromQueue(fileId: string): Promise<AppState> {
  const runtime = server?.getRuntimeState();
  const isActiveDownload = Boolean(
    runtime?.transfer.active &&
    runtime.transfer.direction === 'download' &&
    selectedFiles[0]?.id === fileId
  );
  if (isActiveDownload) {
    addLog('warn', 'Cancel the active download before removing it from the queue.');
    return collectState();
  }

  const file = selectedFiles.find((item) => item.id === fileId);
  if (!file) {
    addLog('info', 'Queued file was already removed.');
    return collectState();
  }

  selectedFiles = selectedFiles.filter((item) => item.id !== fileId);
  server?.setOutgoingFiles(() => selectedFiles);
  addLog('info', `Removed ${file.name} from the Mac download queue.`);
  broadcastState();
  return collectState();
}

async function clearOutgoingQueue(): Promise<AppState> {
  const runtime = server?.getRuntimeState();
  if (runtime?.transfer.active && runtime.transfer.direction === 'download' && selectedFiles[0]) {
    const activeFile = selectedFiles[0];
    const removedCount = Math.max(selectedFiles.length - 1, 0);
    selectedFiles = [activeFile];
    server?.setOutgoingFiles(() => selectedFiles);
    addLog('info', removedCount > 0
      ? `Cleared ${removedCount} queued file${removedCount === 1 ? '' : 's'} after the active download.`
      : 'No queued files to clear after the active download.');
  } else {
    const removedCount = selectedFiles.length;
    selectedFiles = [];
    server?.setOutgoingFiles(() => selectedFiles);
    addLog('info', removedCount > 0
      ? `Cleared ${removedCount} file${removedCount === 1 ? '' : 's'} from the Mac download queue.`
      : 'Mac download queue is already empty.');
  }
  broadcastState();
  return collectState();
}

function emptyCacheSummary(): CacheSummary {
  return {
    pendingUploads: 0,
    recoverableBytes: 0,
    metadataBytes: 0,
    partialFiles: 0
  };
}

function broadcastState(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }
  mainWindow.webContents.send('app:state-updated', buildStateSync());
}

function addLog(level: LogEntry['level'], message: string): void {
  logs = [
    {
      id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      timestamp: Date.now(),
      level,
      message
    },
    ...logs
  ].slice(0, 120);
  broadcastState();
}

function addHistoryFromTransfer(snapshot: TransferSnapshot): void {
  if (snapshot.active || snapshot.phase === 'idle' || snapshot.phase === 'transferring' || !snapshot.fileName) {
    return;
  }

  const entry: TransferHistoryEntry = {
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    timestamp: Date.now(),
    direction: snapshot.direction ?? 'download',
    phase: snapshot.phase,
    fileName: snapshot.fileName,
    fileSize: snapshot.fileSize,
    transferredBytes: snapshot.transferredBytes,
    percentage: snapshot.percentage,
    clientIp: snapshot.clientIp,
    resumable: snapshot.resumable,
    note: snapshot.error
  };

  history = [entry, ...history].slice(0, MAX_HISTORY_ITEMS);
  void saveHistory();
  broadcastState();
}

function historyPath(): string {
  return path.join(app.getPath('userData'), 'hotdrop-history.json');
}

async function loadHistory(): Promise<void> {
  try {
    const parsed = JSON.parse(await fsp.readFile(historyPath(), 'utf8')) as TransferHistoryEntry[];
    history = Array.isArray(parsed) ? parsed.filter(isHistoryEntry).slice(0, MAX_HISTORY_ITEMS) : [];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      addLog('warn', 'Could not read HotDrop history; starting empty.');
    }
    history = [];
  }
}

async function saveHistory(): Promise<void> {
  try {
    await fsp.mkdir(path.dirname(historyPath()), { recursive: true });
    await fsp.writeFile(historyPath(), JSON.stringify(history, null, 2), { mode: 0o600 });
  } catch {
    addLog('warn', 'Could not save HotDrop history.');
  }
}

function isHistoryEntry(value: unknown): value is TransferHistoryEntry {
  const entry = value as TransferHistoryEntry;
  return Boolean(entry) &&
    typeof entry.id === 'string' &&
    Number.isFinite(entry.timestamp) &&
    (entry.direction === 'download' || entry.direction === 'upload') &&
    (entry.phase === 'complete' || entry.phase === 'error' || entry.phase === 'canceled' || entry.phase === 'paused') &&
    typeof entry.fileName === 'string' &&
    Number.isFinite(entry.fileSize) &&
    Number.isFinite(entry.transferredBytes);
}

async function clearHistory(): Promise<AppState> {
  history = [];
  await saveHistory();
  addLog('info', 'Transfer history cleared.');
  broadcastState();
  return collectState();
}

async function clearMacCache(): Promise<AppState> {
  if (!server) {
    addLog('info', 'No running session cache to clear.');
    return collectState();
  }
  try {
    await server.clearUploadResumeData();
  } catch (error) {
    addLog('warn', error instanceof Error ? error.message : 'Could not clear partial files.');
  }
  broadcastState();
  return collectState();
}

function ensurePowerBlocker(): void {
  if (powerBlockerId === null) {
    powerBlockerId = powerSaveBlocker.start('prevent-app-suspension');
  }
}

function releasePowerBlocker(): void {
  if (powerBlockerId !== null && powerSaveBlocker.isStarted(powerBlockerId)) {
    powerSaveBlocker.stop(powerBlockerId);
  }
  powerBlockerId = null;
}

function normalizePort(value: number): number {
  if (!Number.isSafeInteger(value) || value < 1024 || value > 65535) {
    return DEFAULT_PORT;
  }
  return value;
}

function normalizeMaxUploadSize(value: number): number {
  const MIN = 1 * 1024 * 1024; // 1 MB floor
  return Number.isSafeInteger(value) && value >= MIN ? value : DEFAULT_MAX_UPLOAD_SIZE;
}

app.whenReady().then(async () => {
  app.setName('HotDrop');
  app.setAboutPanelOptions({
    applicationName: 'HotDrop',
    applicationVersion: app.getVersion(),
    copyright: 'Local file transfer for private hotspot/LAN use.'
  });
  receiveFolder = defaultReceiveFolder();
  await loadHistory();
  addLog('info', 'HotDrop ready.');
  createWindow();

  ipcMain.handle('app:get-state', () => collectState());
  ipcMain.handle('app:list-interfaces', () => refreshInterfaces());
  ipcMain.handle('app:start-server', (_event, options: StartServerOptions) => startServer(options));
  ipcMain.handle('app:stop-server', () => stopServer());
  ipcMain.handle('app:regenerate-session', () => regenerateSession());
  ipcMain.handle('app:pause-transfer', () => pauseTransfer());
  ipcMain.handle('app:clear-transfer', () => clearTransfer());
  ipcMain.handle('app:cancel-transfer', () => cancelTransfer());
  ipcMain.handle('app:select-outgoing-file', () => chooseOutgoingFile());
  ipcMain.handle('app:set-outgoing-file-path', (_event, filePath: string) => setOutgoingFilePath(filePath));
  ipcMain.handle('app:add-outgoing-file-paths', (_event, filePaths: string[]) => addOutgoingFilePaths(filePaths));
  ipcMain.handle('app:choose-receive-folder', () => chooseReceiveFolder());
  ipcMain.handle('app:copy-url', (_e, ip?: string) => copyServerUrl(ip));
  ipcMain.handle('app:remove-outgoing-file', (_event, fileId: string) => removeOutgoingFileFromQueue(fileId));
  ipcMain.handle('app:clear-outgoing-queue', () => clearOutgoingQueue());
  ipcMain.handle('app:clear-history', () => clearHistory());
  ipcMain.handle('app:clear-mac-cache', () => clearMacCache());

  ipcMain.handle('window:toggle-compact', (): boolean => {
    if (!mainWindow) return false;
    isCompact = !isCompact;
    const { width, height } = isCompact ? COMPACT_SIZE : FULL_SIZE;
    mainWindow.setResizable(true);
    mainWindow.setMinimumSize(width, height);
    mainWindow.setMaximumSize(width, height);
    mainWindow.setSize(width, height, true);
    mainWindow.setResizable(false);
    return isCompact;
  });

  void startDefaultSession();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('before-quit', () => {
  if (server) {
    void server.stop('App quit.');
  }
  releasePowerBlocker();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
