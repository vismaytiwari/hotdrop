type HotDropApi = {
  getState: () => Promise<any>;
  listInterfaces: () => Promise<any>;
  startServer: (options: any) => Promise<any>;
  stopServer: () => Promise<any>;
  regenerateSession: () => Promise<any>;
  pauseTransfer: () => Promise<any>;
  clearTransfer: () => Promise<any>;
  cancelTransfer: () => Promise<any>;
  selectOutgoingFile: () => Promise<any>;
  setDroppedFile: (file: File) => Promise<any>;
  setDroppedFiles: (files: File[]) => Promise<any>;
  chooseReceiveFolder: () => Promise<any>;
  copyUrl: (ip?: string) => Promise<any>;
  removeOutgoingFile: (fileId: string) => Promise<any>;
  clearOutgoingQueue: () => Promise<any>;
  clearHistory: () => Promise<any>;
  clearMacCache: () => Promise<any>;
  toggleCompact: () => Promise<boolean>;
  onStateUpdate: (callback: (state: any) => void) => () => void;
};

interface Window {
  hotdrop: HotDropApi;
}

const elements = {
  statusPill: byId('statusPill'),
  queueButton: byId('queueButton') as HTMLButtonElement,
  historyButton: byId('historyButton') as HTMLButtonElement,
  logsButton: byId('logsButton') as HTMLButtonElement,
  cacheButton: byId('cacheButton') as HTMLButtonElement,
  ipSummary: { textContent: '' } as HTMLElement,
  portSummary: { textContent: '' } as HTMLElement,
  ipSelect: byId('ipSelect') as HTMLSelectElement,
  portInput: byId('portInput') as HTMLInputElement,
  passwordInput: byId('passwordInput') as HTMLInputElement,
  maxUploadSizeSelect: byId('maxUploadSizeSelect') as HTMLSelectElement,

  startStopButton: byId('startStopButton') as HTMLButtonElement,
  copyUrlButton: byId('copyUrlButton') as HTMLButtonElement,
  qrImage: byId('qrImage') as HTMLImageElement,
  qrEmpty: byId('qrEmpty'),
  serverUrl: byId('serverUrl'),
  sendCard: byId('sendCard'),
  selectFileButton: byId('selectFileButton') as HTMLButtonElement,
  dropZone: byId('dropZone'),
  dropTitle: byId('dropTitle'),
  dropSubtitle: byId('dropSubtitle'),
  outgoingMeta: byId('outgoingMeta'),
  chooseFolderButton: byId('chooseFolderButton') as HTMLButtonElement,
  receiveFolder: byId('receiveFolder'),
  uploadStatus: byId('uploadStatus'),
  manualStopButton: byId('manualStopButton') as HTMLButtonElement,
  pauseTransferButton: byId('pauseTransferButton') as HTMLButtonElement,
  cancelTransferButton: byId('cancelTransferButton') as HTMLButtonElement,
  transferCard: byId('transferCard'),
  transferTitle: byId('transferTitle'),
  directionPill: byId('directionPill'),
  transferStageIcon: byId('transferStageIcon'),
  transferStageLabel: byId('transferStageLabel'),
  transferStageName: byId('transferStageName'),
  transferStageMeta: byId('transferStageMeta'),
  progressFill: byId('progressFill') as HTMLElement,
  progressMetric: byId('progressMetric'),
  bytesMetric: byId('bytesMetric'),
  speedMetric: byId('speedMetric'),
  etaMetric: byId('etaMetric'),
  clientMetric: byId('clientMetric'),
  rangeMetric: byId('rangeMetric'),
  sessionToken: byId('sessionToken'),
  passwordEnabled: byId('passwordEnabled'),
  encryptionState: byId('encryptionState'),
  idleCountdown: byId('idleCountdown'),
  connectedClientIp: byId('connectedClientIp'),
  logs: byId('logs'),
  compactToggle: byId('compactToggle') as HTMLButtonElement,
  compactPanel: byId('compactPanel'),
  cpIdle: byId('cpIdle'),
  cpQrImage: byId('cpQrImage') as HTMLImageElement,
  cpQrEmpty: byId('cpQrEmpty'),
  cpUrl: { textContent: '' } as HTMLElement,
  cpCopyBtn: byId('cpCopyBtn') as HTMLButtonElement,
  cpXferPanel: byId('cpXferPanel'),
  cpDirection: { textContent: '', classList: { toggle: () => {} } } as unknown as HTMLElement,
  cpFileName: { textContent: '' } as unknown as HTMLElement,
  cpFill: byId('cpFill') as HTMLElement,
  cpProgressPct: byId('cpProgressPct'),
  cpBytes: { textContent: '' } as unknown as HTMLElement,
  cpSpeed: byId('cpSpeed'),
  cpEta: byId('cpEta'),
  modal: byId('modal'),
  modalTitle: byId('modalTitle'),
  modalBody: byId('modalBody'),
  modalActions: byId('modalActions'),
  modalCloseButton: byId('modalCloseButton') as HTMLButtonElement
};

let latestState: any = null;
let userEditingIp = false;
let lastRenderedLogId = '';
let activeModal: 'queue' | 'history' | 'logs' | 'storage' | null = null;

init();

async function init(): Promise<void> {
  bindEvents();
  renderState(await window.hotdrop.getState());
  window.hotdrop.onStateUpdate(renderState);
  setInterval(() => {
    if (latestState) {
      renderState(latestState);
    }
  }, 1000);
}

function bindEvents(): void {
  elements.startStopButton.addEventListener('click', async () => {
    const password = elements.passwordInput.value.trim();
    if (!password) {
      addLocalLog('Password cannot be empty.');
      return;
    }
    await window.hotdrop.startServer({
      selectedIp: elements.ipSelect.value,
      port: Number.parseInt(elements.portInput.value, 10),
      password,
      receiveFolder: latestState.receiveFolder,
      maxUploadSize: Number.parseInt(elements.maxUploadSizeSelect.value, 10),
      encryptionEnabled: true
    });
  });

  elements.manualStopButton.addEventListener('click', () => window.hotdrop.stopServer());
  elements.pauseTransferButton.addEventListener('click', () => window.hotdrop.pauseTransfer());
  elements.cancelTransferButton.addEventListener('click', () => {
    if (latestState?.transfer?.active) {
      return window.hotdrop.cancelTransfer();
    }
    return window.hotdrop.clearTransfer();
  });
  elements.copyUrlButton.addEventListener('click', () => window.hotdrop.copyUrl(elements.ipSelect.value || undefined));
  elements.selectFileButton.addEventListener('click', () => window.hotdrop.selectOutgoingFile());
  elements.chooseFolderButton.addEventListener('click', () => addLocalLog('Receive folder is fixed to Movies/HotDrop.'));
  elements.queueButton.addEventListener('click', () => openModal('queue'));
  elements.historyButton.addEventListener('click', () => openModal('history'));
  elements.logsButton.addEventListener('click', () => openModal('logs'));
  elements.cacheButton.addEventListener('click', () => openModal('storage'));
  elements.modalCloseButton.addEventListener('click', closeModal);
  elements.modal.addEventListener('click', (event) => {
    if (event.target === elements.modal) closeModal();
  });

  elements.cpCopyBtn.addEventListener('click', () => window.hotdrop.copyUrl());

  elements.compactToggle.addEventListener('click', async () => {
    const compact = await window.hotdrop.toggleCompact();
    document.querySelector('.shell')!.classList.toggle('compact', compact);
    // flip icon: in compact mode show expand arrows, in full mode show collapse arrows
    const icon = elements.compactToggle.querySelector('svg')!;
    icon.innerHTML = compact
      ? '<path d="M1 1L5 5M5 5V2M5 5H2"/><path d="M13 13L9 9M9 9V12M9 9H12"/><path d="M5 9L1 13M1 13V10M1 13H4"/><path d="M9 5L13 1M13 1V4M13 1H10"/>'
      : '<path d="M1 5L5 1M5 1H2M5 1V4"/><path d="M13 9L9 13M9 13H12M9 13V10"/><path d="M5 13L1 9M1 9V12M1 9H4"/><path d="M9 1L13 5M13 5V2M13 5H10"/>';
  });
  elements.ipSelect.addEventListener('focus', () => { userEditingIp = true; });
  elements.ipSelect.addEventListener('blur', () => { userEditingIp = false; });

  for (const eventName of ['dragenter', 'dragover']) {
    elements.dropZone.addEventListener(eventName, (event) => {
      event.preventDefault();
      elements.dropZone.classList.add('dragging');
    });
  }

  for (const eventName of ['dragleave', 'drop']) {
    elements.dropZone.addEventListener(eventName, (event) => {
      event.preventDefault();
      elements.dropZone.classList.remove('dragging');
    });
  }

  elements.dropZone.addEventListener('drop', async (event) => {
    const files = Array.from(event.dataTransfer?.files || []);
    if (files.length === 0) {
      return;
    }
    await window.hotdrop.setDroppedFiles(files);
  });
}

function renderState(state: any): void {
  latestState = state;
  const running = state.status !== 'stopped';
  const transfer = state.transfer;

  elements.statusPill.textContent = titleCase(state.status);
  elements.statusPill.classList.toggle('neutral', state.status === 'stopped');
  elements.ipSummary.textContent = state.selectedIp || 'No IP selected';
  elements.portSummary.textContent = `Port ${state.port}`;
  elements.portInput.value = String(state.port);
  elements.maxUploadSizeSelect.value = String(state.maxUploadSize);

  elements.startStopButton.textContent = running ? 'Apply & restart' : 'Start session';
  elements.copyUrlButton.disabled = !state.serverUrl;
  elements.manualStopButton.disabled = !running;
  const canClearTransfer = isClearableTransfer(state.transfer);
  elements.pauseTransferButton.hidden = !(state.transfer.active && state.transfer.direction === 'upload');
  elements.pauseTransferButton.disabled = !(state.transfer.active && state.transfer.direction === 'upload');
  elements.cancelTransferButton.textContent = state.transfer.active ? 'Cancel' : canClearTransfer ? 'Clear' : 'Cancel';
  elements.cancelTransferButton.disabled = !state.transfer.active && !canClearTransfer;
  elements.chooseFolderButton.disabled = true;

  if (!userEditingIp) {
    renderInterfaces(state);
  }

  elements.qrImage.src = state.qrDataUrl || '';
  elements.qrEmpty.style.display = state.qrDataUrl ? 'none' : 'block';
  elements.serverUrl.textContent = state.serverUrl || 'Server stopped';
  elements.receiveFolder.textContent = state.receiveFolder;

  renderOutgoing(state.outgoingQueue || []);
  renderTransfer(transfer, state.outgoingFile, state.outgoingQueue || []);
  renderSafety(state);
  renderLogs(state.logs);
  renderCompactPanel(state);
  renderActiveModal();

  elements.uploadStatus.textContent = 'Incoming files save here automatically.';
}

function renderInterfaces(state: any): void {
  const currentValue = elements.ipSelect.value || state.selectedIp;
  elements.ipSelect.replaceChildren(
    ...state.localInterfaces.map((item: any) => {
      const option = document.createElement('option');
      option.value = item.address;
      option.textContent = item.address + (item.warning ? ' !' : '');
      return option;
    })
  );
  elements.ipSelect.value = state.localInterfaces.some((item: any) => item.address === currentValue)
    ? currentValue
    : state.selectedIp;
  if (state.status !== 'stopped') {
    elements.ipSelect.value = state.selectedIp;
  }
  const locked = state.transfer.active;
  elements.ipSelect.disabled = locked;
  elements.portInput.disabled = locked;
  elements.passwordInput.disabled = locked;
  elements.maxUploadSizeSelect.disabled = locked;
}

function renderOutgoing(queue: any[]): void {
  const first = queue[0];
  elements.sendCard.classList.toggle('has-file', Boolean(first));
  if (!first) {
    elements.dropTitle.textContent = 'Drop files';
    elements.dropSubtitle.textContent = 'or select from the Mac';
    elements.outgoingMeta.textContent = 'The selected file appears in Live Transfer.';
    return;
  }

  elements.dropTitle.textContent = queue.length === 1 ? '1 file queued' : `${queue.length} files queued`;
  elements.dropSubtitle.textContent = first.name;
  elements.outgoingMeta.textContent = queue.length === 1
    ? 'Ready for Android download.'
    : `Next up: ${first.name}`;
}

function renderTransfer(transfer: any, outgoingFile: any, outgoingQueue: any[]): void {
  const view = transferView(transfer, outgoingFile, outgoingQueue);
  elements.transferTitle.textContent = view.header;
  elements.directionPill.textContent = view.pill;
  elements.directionPill.classList.toggle('neutral', view.kind === 'idle');
  elements.directionPill.classList.toggle('download', view.kind === 'download');
  elements.directionPill.classList.toggle('upload', view.kind === 'upload');
  elements.transferCard.classList.toggle('is-active', Boolean(transfer.active));
  elements.transferCard.classList.toggle('direction-download', view.kind === 'download');
  elements.transferCard.classList.toggle('direction-upload', view.kind === 'upload');
  elements.transferStageIcon.textContent = view.icon;
  elements.transferStageLabel.textContent = view.label;
  elements.transferStageName.textContent = view.name;
  elements.transferStageMeta.textContent = view.meta;
  elements.progressFill.style.width = `${Math.max(0, Math.min(100, transfer.percentage || 0)).toFixed(2)}%`;
  elements.progressMetric.textContent = `${(transfer.percentage || 0).toFixed(1)}%`;
  elements.bytesMetric.textContent = `${formatBytes(transfer.transferredBytes || 0)} / ${formatBytes(transfer.fileSize || 0)}`;
  elements.speedMetric.textContent = formatSpeed(transfer.speedBytesPerSecond || 0);
  elements.etaMetric.textContent = transfer.etaSeconds == null ? '--' : formatDuration(transfer.etaSeconds);
  elements.clientMetric.textContent = transfer.clientIp || '--';
  elements.rangeMetric.textContent = transfer.rangeInfo || '--';
}

function transferView(transfer: any, outgoingFile: any, outgoingQueue: any[] = []): {
  kind: 'idle' | 'download' | 'upload';
  header: string;
  pill: string;
  icon: string;
  label: string;
  name: string;
  meta: string;
} {
  const directionKind = transfer.direction === 'download'
    ? 'download'
    : transfer.direction === 'upload' ? 'upload' : null;

  if (transfer.active && directionKind) {
    return {
      kind: directionKind,
      header: transfer.fileName || 'Transferring',
      pill: directionKind === 'download' ? '↓ Mac → Android' : '↑ Android → Mac',
      icon: directionKind === 'download' ? '↓' : '↑',
      label: directionKind === 'download' ? 'Sending to Android' : 'Receiving from Android',
      name: transfer.fileName || 'Active transfer',
      meta: `${formatBytes(transfer.transferredBytes || 0)} / ${formatBytes(transfer.fileSize || 0)} · ${formatSpeed(transfer.speedBytesPerSecond || 0)}`
    };
  }

  if (transfer.fileName && directionKind && transfer.phase !== 'idle') {
    return {
      kind: directionKind,
      header: titleCase(transfer.phase),
      pill: directionKind === 'download' ? '↓ Mac → Android' : '↑ Android → Mac',
      icon: transfer.phase === 'complete' ? '✓' : transfer.phase === 'error' ? '!' : '×',
      label: `${directionKind === 'download' ? 'Mac to Android' : 'Android to Mac'} · ${transfer.phase}`,
      name: transfer.fileName,
      meta: `${formatBytes(transfer.transferredBytes || 0)} / ${formatBytes(transfer.fileSize || 0)}`
    };
  }

  if (outgoingFile) {
    const queueSuffix = outgoingQueue.length > 1 ? ` · ${outgoingQueue.length} queued` : '';
    return {
      kind: 'download',
      header: 'Ready',
      pill: '↓ Mac → Android',
      icon: '↓',
      label: outgoingQueue.length > 1 ? 'Mac to Android queue' : 'Selected for Android download',
      name: outgoingFile.name,
      meta: `${formatBytes(outgoingFile.size)} · ${outgoingFile.mimeType || 'application/octet-stream'} · resumable${queueSuffix}`
    };
  }

  return {
    kind: 'idle',
    header: 'Idle',
    pill: 'No active transfer',
    icon: '•',
    label: 'No active transfer',
    name: 'Ready to send or receive',
    meta: 'Select a Mac file or upload from Android.'
  };
}

function isClearableTransfer(transfer: any): boolean {
  return Boolean(transfer && !transfer.active && transfer.phase !== 'idle' && transfer.fileName);
}

function renderSafety(state: any): void {
  elements.sessionToken.textContent = state.sessionToken ? `${state.sessionToken.slice(0, 12)}...${state.sessionToken.slice(-8)}` : '--';
  elements.passwordEnabled.textContent = state.passwordEnabled ? 'Enabled' : 'Disabled';
  elements.encryptionState.textContent = 'HTTPS (TLS)';
  elements.idleCountdown.textContent = state.idleRemainingMs > 0 ? formatDuration(state.idleRemainingMs / 1000) : '--';
  elements.connectedClientIp.textContent = state.connectedClientIp || '--';
}

function renderCompactPanel(state: any): void {
  const transfer = state.transfer || {};
  const active = Boolean(transfer.active);

  elements.compactPanel.classList.toggle('is-active', active);

  // QR / idle view
  if (state.qrDataUrl) {
    elements.cpQrImage.src = state.qrDataUrl;
    elements.cpQrImage.style.display = 'block';
    elements.cpQrEmpty.style.display = 'none';
  } else {
    elements.cpQrImage.style.display = 'none';
    elements.cpQrEmpty.style.display = 'flex';
  }
  elements.cpUrl.textContent = state.serverUrl || 'Server not running';
  elements.cpCopyBtn.disabled = !state.serverUrl;

  // Transfer view
  const direction = transfer.direction === 'download' ? 'Mac \u2192 Android'
    : transfer.direction === 'upload' ? 'Android \u2192 Mac' : '--';
  elements.cpFill.style.width = `${Math.max(0, Math.min(100, transfer.percentage || 0)).toFixed(2)}%`;
  elements.cpProgressPct.textContent = `${(transfer.percentage || 0).toFixed(1)}%`;
  elements.cpSpeed.textContent = formatSpeed(transfer.speedBytesPerSecond || 0);
  elements.cpEta.textContent = transfer.etaSeconds == null ? '--' : formatDuration(transfer.etaSeconds);
}

function renderLogs(logs: any[]): void {
  const nextFirstLogId = logs?.[0]?.id || '';
  if (nextFirstLogId === lastRenderedLogId) {
    return;
  }

  const distanceFromBottom = elements.logs.scrollHeight - elements.logs.scrollTop - elements.logs.clientHeight;
  const shouldStickToBottom = distanceFromBottom < 8;
  elements.logs.innerHTML = (logs || [])
    .map((entry) => {
      const time = new Date(entry.timestamp).toLocaleTimeString();
      const level = entry.level.toUpperCase();
      const cls =
        level === 'SUCCESS' ? 'log-success' :
        level === 'ERROR'   ? 'log-error' :
        level === 'WARN'    ? 'log-warn' : 'log-info';
      return `<span class="${cls}">[${time}] ${level.padEnd(7)} ${escapeHtml(entry.message)}</span>`;
    })
    .join('\n');
  lastRenderedLogId = nextFirstLogId;
  if (shouldStickToBottom) {
    elements.logs.scrollTop = elements.logs.scrollHeight;
  }
}

function openModal(mode: 'queue' | 'history' | 'logs' | 'storage'): void {
  activeModal = mode;
  elements.modal.classList.remove('hidden');
  renderActiveModal();
}

function closeModal(): void {
  activeModal = null;
  elements.modal.classList.add('hidden');
}

function renderActiveModal(): void {
  if (!activeModal || !latestState) {
    return;
  }

  if (activeModal === 'queue') {
    renderQueueModal();
  } else if (activeModal === 'history') {
    renderHistoryModal();
  } else if (activeModal === 'logs') {
    renderLogsModal();
  } else {
    renderStorageModal();
  }
}

function renderQueueModal(): void {
  elements.modalTitle.textContent = 'Mac → Android Queue';
  const queue = latestState.outgoingQueue || [];
  const activeDownload = Boolean(latestState.transfer?.active && latestState.transfer.direction === 'download');
  elements.modalBody.innerHTML = queue.length === 0
    ? '<div class="modal-empty">No Mac files queued.</div>'
    : `<div class="history-list">${queue.map((item: any) => queueItemHtml(item, activeDownload)).join('')}</div>`;
  elements.modalActions.innerHTML = '<button class="btn-sm" id="clearQueueButton">Clear queue</button>';

  for (const button of Array.from(elements.modalBody.querySelectorAll<HTMLButtonElement>('[data-remove-file-id]'))) {
    button.addEventListener('click', () => window.hotdrop.removeOutgoingFile(button.dataset.removeFileId || ''));
  }

  const clearButton = document.getElementById('clearQueueButton') as HTMLButtonElement | null;
  if (clearButton) {
    clearButton.disabled = queue.length === 0 || (activeDownload && queue.length <= 1);
    clearButton.addEventListener('click', () => window.hotdrop.clearOutgoingQueue());
  }
}

function renderHistoryModal(): void {
  elements.modalTitle.textContent = 'History';
  const items = latestState.history || [];
  elements.modalBody.innerHTML = items.length === 0
    ? '<div class="modal-empty">No transfer history yet.</div>'
    : `<div class="history-list">${items.map(historyItemHtml).join('')}</div>`;
  elements.modalActions.innerHTML = '<button class="btn-sm" id="clearHistoryButton">Clear history</button>';
  const clearButton = document.getElementById('clearHistoryButton') as HTMLButtonElement | null;
  if (clearButton) {
    clearButton.disabled = items.length === 0;
    clearButton.addEventListener('click', () => window.hotdrop.clearHistory());
  }
}

function renderLogsModal(): void {
  elements.modalTitle.textContent = 'Logs';
  const logs = latestState.logs || [];
  elements.modalBody.innerHTML = logs.length === 0
    ? '<div class="modal-empty">No logs yet.</div>'
    : `<div class="modal-logs">${logs.map(logLineHtml).join('\n')}</div>`;
  elements.modalActions.innerHTML = '';
}

function renderStorageModal(): void {
  elements.modalTitle.textContent = 'Storage';
  const cache = latestState.cacheSummary || {};
  elements.modalBody.innerHTML = `
    <div class="storage-list">
      <div class="storage-item">
        <div>
          <strong>Mac resumable upload data</strong>
          <span class="storage-meta">${formatBytes(cache.recoverableBytes || 0)} recoverable · ${cache.pendingUploads || 0} pending upload${cache.pendingUploads === 1 ? '' : 's'} · ${cache.partialFiles || 0} partial file${cache.partialFiles === 1 ? '' : 's'}</span>
        </div>
        <span class="history-status">${formatBytes(cache.metadataBytes || 0)}</span>
      </div>
      <div class="storage-item">
        <div>
          <strong>Android browser resume data</strong>
          <span class="storage-meta">Cleared from the Android page only. HotDrop will not touch any other browser data.</span>
        </div>
        <span class="history-status paused">Phone</span>
      </div>
    </div>`;
  elements.modalActions.innerHTML = '<button class="btn-sm" id="clearMacCacheButton">Clear Mac partials</button>';
  const clearButton = document.getElementById('clearMacCacheButton') as HTMLButtonElement | null;
  if (clearButton) {
    clearButton.disabled = Boolean(latestState.transfer?.active) || ((cache.pendingUploads || 0) === 0 && (cache.metadataBytes || 0) === 0);
    clearButton.addEventListener('click', () => window.hotdrop.clearMacCache());
  }
}

function historyItemHtml(entry: any): string {
  const direction = entry.direction === 'download' ? 'Mac → Android' : 'Android → Mac';
  const time = new Date(entry.timestamp).toLocaleString();
  const percent = Number.isFinite(entry.percentage) ? `${entry.percentage.toFixed(1)}%` : '--';
  return `
    <div class="history-item">
      <div class="history-main">
        <span class="history-name">${escapeHtml(entry.fileName || 'Unknown file')}</span>
        <span class="history-meta">${direction} · ${formatBytes(entry.transferredBytes || 0)} / ${formatBytes(entry.fileSize || 0)} · ${percent} · ${time}${entry.clientIp ? ' · ' + escapeHtml(entry.clientIp) : ''}</span>
      </div>
      <span class="history-status ${entry.phase}">${escapeHtml(entry.phase || 'unknown')}</span>
    </div>`;
}

function queueItemHtml(item: any, activeDownload: boolean): string {
  const isActive = activeDownload && item.queueIndex === 0;
  const status = isActive ? 'active' : item.queueIndex === 0 ? 'next' : `#${item.queueIndex + 1}`;
  return `
    <div class="history-item">
      <div class="history-main">
        <span class="history-name">${escapeHtml(item.name || 'Unknown file')}</span>
        <span class="history-meta">${formatBytes(item.size || 0)} · ${escapeHtml(item.mimeType || 'application/octet-stream')} · ${isActive ? 'downloading now' : item.queueIndex === 0 ? 'next download' : 'queued'}</span>
      </div>
      <div class="queue-actions">
        <span class="history-status ${isActive ? 'paused' : ''}">${escapeHtml(status)}</span>
        <button class="btn-sm" data-remove-file-id="${escapeHtml(item.id || '')}" ${isActive ? 'disabled' : ''}>Remove</button>
      </div>
    </div>`;
}

function logLineHtml(entry: any): string {
  const time = new Date(entry.timestamp).toLocaleTimeString();
  const level = String(entry.level || 'info').toUpperCase();
  const cls =
    level === 'SUCCESS' ? 'log-success' :
    level === 'ERROR'   ? 'log-error' :
    level === 'WARN'    ? 'log-warn' : 'log-info';
  return `<span class="${cls}">[${time}] ${level.padEnd(7)} ${escapeHtml(entry.message || '')}</span>`;
}

function addLocalLog(message: string): void {
  const time = new Date().toLocaleTimeString();
  const html = `<span class="log-warn">[${time}] WARN    ${escapeHtml(message)}</span>\n`;
  elements.logs.innerHTML = html + elements.logs.innerHTML;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function byId(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`Missing element #${id}`);
  }
  return element;
}

function formatBytes(value: number): string {
  if (!Number.isFinite(value)) {
    return '--';
  }
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let size = value;
  let index = 0;
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024;
    index += 1;
  }
  return `${size.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function formatSpeed(value: number): string {
  return `${(value / 1024 / 1024).toFixed(2)} MB/s`;
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds)) {
    return '--';
  }
  const rounded = Math.max(0, Math.round(seconds));
  const days = Math.floor(rounded / 86400);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const remainingSeconds = rounded % 60;
  if (days > 0) {
    return `${days}d ${Math.floor((rounded % 86400) / 3600)}h`;
  }
  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  if (minutes > 0) {
    return `${minutes}m ${remainingSeconds}s`;
  }
  return `${remainingSeconds}s`;
}

function titleCase(value: string): string {
  return value.slice(0, 1).toUpperCase() + value.slice(1);
}
