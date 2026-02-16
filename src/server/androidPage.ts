export function renderAndroidPage(nonce: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>HotDrop</title>
  <style nonce="${nonce}">
    :root {
      color-scheme: dark;
      --bg:        #08080f;
      --card:      #0e0e1c;
      --surface:   #0a0a16;
      --border:    rgba(255,255,255,0.08);
      --border-mid:rgba(255,255,255,0.14);
      --text:      #e4eaff;
      --text-2:    #8090b8;
      --cyan:      #22d3ee;
      --pink:      #f472b6;
      --violet:    #a78bfa;
      --green:     #2de88f;
      --green-bg:  rgba(45,232,143,0.10);
      --green-txt: #9df5d3;
      --green-dark:#041e0e;
      --blue:      #60a5fa;
      --amber:     #fbbf24;
      --red:       #f87171;
      --red-bg:    rgba(248,113,113,0.12);
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      font-size: 16px;
      -webkit-text-size-adjust: 100%;
    }
    *, *::before, *::after { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--bg);
      color: var(--text);
      min-height: 100dvh;
      -webkit-font-smoothing: antialiased;
    }
    main {
      width: 100%;
      max-width: 480px;
      margin: 0 auto;
      padding: 1rem 1rem 2rem;
    }
    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      padding: 1.2rem 0 0.6rem;
    }
    h1 {
      margin: 0;
      font-size: clamp(1.5rem, 7vw, 2rem);
      font-weight: 800;
      letter-spacing: -0.02em;
      background: linear-gradient(135deg, var(--cyan) 0%, var(--violet) 100%);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      background-clip: text;
    }
    h2 {
      margin: 0 0 0.8rem;
      font-size: 0.75rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--cyan);
    }
    p { margin: 0; color: var(--text-2); line-height: 1.5; font-size: 0.9rem; }

    button, input, select { font: inherit; border: 0; border-radius: 0.65rem; }
    button {
      min-height: 3rem;
      padding: 0 1.2rem;
      color: var(--green-dark);
      background: var(--green);
      font-weight: 700;
      font-size: 0.95rem;
      cursor: pointer;
      transition: opacity 0.15s;
    }
    button.secondary {
      color: var(--text);
      background: var(--surface);
      border: 1px solid var(--border-mid);
    }
    button.danger {
      color: #fff;
      background: var(--red-bg);
      border: 1px solid rgba(248,113,113,0.3);
      color: var(--red);
    }
    button:disabled { opacity: 0.35; }

    input, select {
      width: 100%;
      min-height: 3rem;
      padding: 0 1rem;
      color: var(--text);
      background: var(--surface);
      border: 1px solid var(--border-mid);
      font-size: 1rem;
    }
    input::placeholder { color: var(--text-2); }
    select { appearance: none; -webkit-appearance: none; }

    .pill {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      padding: 0.4rem 0.75rem;
      border-radius: 999px;
      background: var(--green-bg);
      color: var(--green-txt);
      font-size: 0.78rem;
      font-weight: 700;
      white-space: nowrap;
    }
    .pill.disconnected {
      background: rgba(255,255,255,0.05);
      color: var(--text-2);
    }

    .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 1rem;
      padding: 1rem;
      margin: 0.75rem 0;
    }
    .stack { display: grid; gap: 0.75rem; }
    .row { display: flex; gap: 0.6rem; }
    .row > * { flex: 1; min-width: 0; }

    .muted { color: var(--text-2); font-size: 0.85rem; }

    .tls-note {
      display: flex;
      align-items: flex-start;
      gap: 0.5rem;
      padding: 0.7rem 0.9rem;
      border-radius: 0.75rem;
      background: rgba(34,211,238,0.06);
      border: 1px solid rgba(34,211,238,0.18);
      font-size: 0.82rem;
      color: var(--cyan);
      line-height: 1.4;
    }
    .tls-note em { color: var(--violet); font-style: normal; font-weight: 600; }

    .hidden { display: none !important; }

    .fileline {
      padding: 0.8rem 1rem;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 0.75rem;
      overflow-wrap: anywhere;
      font-size: 0.9rem;
      color: var(--text);
      line-height: 1.5;
    }
    .fileline .fname { font-weight: 600; color: var(--text); }
    .fileline .fmeta { color: var(--text-2); font-size: 0.8rem; display: block; margin-top: 0.15rem; }

    .progressShell {
      height: 0.6rem;
      overflow: hidden;
      border-radius: 999px;
      background: rgba(255,255,255,0.07);
    }
    .progressBar {
      width: 0%;
      height: 100%;
      background: linear-gradient(90deg, var(--green), var(--blue));
      border-radius: 999px;
      transition: width 160ms ease;
    }

    .metrics {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 0.5rem;
    }
    .metric {
      padding: 0.65rem 0.7rem;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 0.75rem;
      min-width: 0;
    }
    .metric strong {
      display: block;
      font-size: 1rem;
      font-weight: 700;
      color: var(--text);
      overflow-wrap: anywhere;
    }
    .metric span {
      display: block;
      color: var(--pink);
      font-size: 0.7rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      margin-top: 0.15rem;
    }

    .speedline {
      display: grid;
      grid-template-columns: auto 1fr;
      gap: 0.75rem;
      align-items: center;
      padding: 0.75rem 1rem;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 0.75rem;
    }
    .speedline span {
      color: var(--pink);
      font-size: 0.82rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      white-space: nowrap;
    }

    @media (max-width: 400px) {
      main { padding: 0.75rem 0.75rem 2rem; }
      .metrics { grid-template-columns: repeat(3, 1fr); }
      .row { flex-direction: column; }
    }
  </style>
</head>
<body>
<main>
  <header>
    <div>
      <h1>HotDrop</h1>
      <p id="deviceLine">Local Hotspot Mode</p>
    </div>
    <span class="pill disconnected" id="statusPill">Disconnected</span>
  </header>

  <section class="card stack" id="loginCard">
    <h2>Enter Password</h2>
    <input id="passwordInput" type="password" autocomplete="current-password" placeholder="HotDrop password">
    <button id="loginButton">Connect</button>
    <p id="loginError" class="muted"></p>
  </section>

  <section class="card stack hidden" id="mainCard">
    <h2>Download From Mac</h2>
    <div class="fileline" id="downloadFile">No Mac file selected yet.</div>
    <div class="row">
      <button id="downloadButton" disabled>Download</button>
      <button class="secondary" id="copyLinkButton" disabled>Copy link</button>
    </div>
  </section>

  <section class="card stack hidden" id="uploadCard">
    <h2>Upload To Mac</h2>
    <input id="uploadInput" type="file">
    <div class="fileline" id="uploadFile">Choose one file to upload.</div>
    <label class="speedline">
      <span>Speed</span>
      <select id="uploadSpeedSelect">
        <option value="normal">Normal</option>
        <option value="faster" selected>Faster</option>
        <option value="max">MAX</option>
      </select>
    </label>
    <div class="row">
      <button id="uploadButton" disabled>Upload</button>
      <button class="secondary" id="pauseButton" disabled>Pause</button>
      <button class="secondary" id="resumeButton" disabled>Resume</button>
      <button class="danger" id="cancelButton" disabled>Cancel</button>
    </div>
    <div class="row">
      <button class="secondary" id="clearBrowserDataButton" disabled>Clear resume data</button>
    </div>
    <p id="browserDataLine" class="muted"></p>
  </section>

  <section class="card stack hidden" id="transferCard">
    <h2>Transfer</h2>
    <div class="fileline" id="transferName">Idle</div>
    <div class="progressShell"><div class="progressBar" id="progressBar"></div></div>
    <div class="metrics">
      <div class="metric"><strong id="progressMetric">0%</strong><span>Progress</span></div>
      <div class="metric"><strong id="speedMetric">0 MB/s</strong><span>Speed</span></div>
      <div class="metric"><strong id="etaMetric">--</strong><span>ETA</span></div>
    </div>
    <p id="transferMessage" class="muted"></p>
  </section>
</main>

<script nonce="${nonce}">
(() => {
  const params = new URLSearchParams(location.search);
  const token = params.get('token') || '';
  const storageKey = 'hotdrop-auth-' + token.slice(0, 16);
  const pendingUploadKey = 'hotdrop-pending-upload-' + token.slice(0, 16);
  let authToken = sessionStorage.getItem(storageKey) || localStorage.getItem(storageKey) || '';
  let outgoingFile = null;
  let selectedUploadFile = null;
  let currentUpload = null;
  let pendingUpload = null;
  let abortController = null;
  let chunkSize = 32 * 1024 * 1024;
  let isUploading = false;
  let cancelRequested = false;
  let wakeLock = null;
  let uploadSpeedSamples = [];

  const $ = (id) => document.getElementById(id);
  const els = {
    statusPill: $('statusPill'),
    deviceLine: $('deviceLine'),
    loginCard: $('loginCard'),
    mainCard: $('mainCard'),
    uploadCard: $('uploadCard'),
    transferCard: $('transferCard'),
    passwordInput: $('passwordInput'),
    loginButton: $('loginButton'),
    loginError: $('loginError'),
    downloadFile: $('downloadFile'),
    downloadButton: $('downloadButton'),
    copyLinkButton: $('copyLinkButton'),
    uploadInput: $('uploadInput'),
    uploadFile: $('uploadFile'),
    uploadSpeedSelect: $('uploadSpeedSelect'),
    uploadButton: $('uploadButton'),
    pauseButton: $('pauseButton'),
    resumeButton: $('resumeButton'),
    cancelButton: $('cancelButton'),
    clearBrowserDataButton: $('clearBrowserDataButton'),
    browserDataLine: $('browserDataLine'),
    transferName: $('transferName'),
    progressBar: $('progressBar'),
    progressMetric: $('progressMetric'),
    speedMetric: $('speedMetric'),
    etaMetric: $('etaMetric'),
    transferMessage: $('transferMessage')
  };

  function authHeaders() {
    return {
      'x-hotdrop-token': token,
      'x-hotdrop-auth': authToken
    };
  }

  async function api(path, options = {}) {
    const headers = Object.assign({}, authHeaders(), options.headers || {});
    const response = await fetch(path, Object.assign({}, options, { headers }));
    const data = await response.json().catch(() => ({ ok: false, error: response.statusText }));
    if (!response.ok || data.ok === false) {
      const error = new Error(data.error || response.statusText);
      error.status = response.status;
      throw error;
    }
    return data;
  }

  function showAuthed() {
    els.loginCard.classList.add('hidden');
    els.mainCard.classList.remove('hidden');
    els.uploadCard.classList.remove('hidden');
    els.transferCard.classList.remove('hidden');
    renderUploadFile();
    renderBrowserDataLine();
    updateUploadControls();
  }

  async function login() {
    els.loginError.textContent = '';
    if (!token) {
      els.loginError.textContent = 'Missing session token. Scan the current QR code again.';
      return;
    }
    try {
      const response = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password: els.passwordInput.value })
      });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || 'Login failed.');
      authToken = data.authToken;
      sessionStorage.setItem(storageKey, authToken);
      localStorage.setItem(storageKey, authToken);
      showAuthed();
      await refresh();
    } catch (error) {
      els.loginError.textContent = error.message;
    }
  }

  async function refresh() {
    if (!authToken) return;
    try {
      const session = await api('/api/session?token=' + encodeURIComponent(token));
      chunkSize = session.chunkSize;
      els.statusPill.textContent = session.status === 'transferring' ? 'Transferring' : 'Connected';
      els.statusPill.classList.remove('disconnected');
      els.deviceLine.textContent = session.macDeviceName + ' · ' + (session.connectedClientIp || 'client linked');
      await refreshOutgoing();
    } catch (error) {
      els.statusPill.textContent = 'Disconnected';
      els.statusPill.classList.add('disconnected');
      setMessage(error.message);
    }
  }

  async function refreshOutgoing() {
    try {
      const data = await api('/api/outgoing-files?token=' + encodeURIComponent(token));
      const files = data.files || [];
      outgoingFile = files[0] || null;
      if (!outgoingFile) {
        els.downloadFile.textContent = 'No Mac file selected yet.';
        els.downloadButton.disabled = true;
        els.copyLinkButton.disabled = true;
        return;
      }
      const queueText = files.length > 1 ? ' · ' + files.length + ' queued' : '';
      els.downloadFile.innerHTML = '<strong>' + escapeHtml(outgoingFile.name) + '</strong><span class="muted">' + formatBytes(outgoingFile.size) + ' · ' + escapeHtml(outgoingFile.mimeType) + ' · resumable' + queueText + '</span>';
      els.downloadButton.disabled = isUploading;
      els.copyLinkButton.disabled = isUploading;
    } catch (error) {
      els.downloadFile.textContent = error.message;
    }
  }

  function directDownloadUrl() {
    const query = new URLSearchParams({ token });
    return '/api/download/' + encodeURIComponent(outgoingFile.id) + '?' + query.toString();
  }

  function download() {
    if (!outgoingFile || isUploading) return;
    const anchor = document.createElement('a');
    anchor.href = directDownloadUrl();
    anchor.download = outgoingFile.name;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  }

  async function copyDirectLink() {
    if (!outgoingFile || isUploading) return;
    const url = location.origin + directDownloadUrl();
    await navigator.clipboard.writeText(url);
    log('Direct link copied.');
  }

  function uploadFingerprint(file) {
    return [file.name, file.size, file.lastModified || 0].join(':');
  }

  function readPendingUpload() {
    try {
      const stored = JSON.parse(localStorage.getItem(pendingUploadKey) || 'null');
      if (!stored || typeof stored !== 'object') return null;
      if (!stored.uploadId || !stored.fileName || !Number.isFinite(stored.fileSize)) return null;
      if (stored.protocolVersion !== 1 && stored.protocolVersion !== 2) return null;
      return stored;
    } catch {
      return null;
    }
  }

  function writePendingUpload(next) {
    pendingUpload = next;
    if (pendingUpload) {
      localStorage.setItem(pendingUploadKey, JSON.stringify(pendingUpload));
    } else {
      localStorage.removeItem(pendingUploadKey);
    }
    renderUploadFile();
    renderBrowserDataLine();
    updateUploadControls();
  }

  function savePendingUpload(file, upload, extra = {}) {
    const protocolVersion = upload.protocolVersion || extra.protocolVersion || 1;
    const speedMode = protocolVersion === 1
      ? 'normal'
      : els.uploadSpeedSelect.value === 'max'
        ? 'max'
        : 'faster';
    const completedChunks = Array.isArray(extra.completedChunks)
      ? extra.completedChunks
      : Array.isArray(upload.completedChunks)
        ? upload.completedChunks
        : pendingUpload && Array.isArray(pendingUpload.completedChunks)
          ? pendingUpload.completedChunks
          : [];
    writePendingUpload(Object.assign({}, pendingUpload || {}, {
      protocolVersion,
      uploadId: upload.uploadId,
      fileName: file.name,
      fileSize: file.size,
      mimeType: file.type || 'application/octet-stream',
      lastModified: file.lastModified || 0,
      fingerprint: uploadFingerprint(file),
      speedMode,
      chunkSize: upload.chunkSize || chunkSize,
      totalChunks: upload.totalChunks || (pendingUpload ? pendingUpload.totalChunks : undefined),
      completedChunks,
      uploadedBytes: Number.isFinite(extra.uploadedBytes)
        ? extra.uploadedBytes
        : Number.isFinite(upload.uploadedBytes)
          ? upload.uploadedBytes
          : pendingUpload
            ? pendingUpload.uploadedBytes || 0
            : 0,
      updatedAt: Date.now()
    }, extra));
  }

  function clearPendingUpload() {
    writePendingUpload(null);
  }

  function renderUploadFile() {
    if (selectedUploadFile) {
      const isResume = pendingUpload && pendingUpload.fingerprint === uploadFingerprint(selectedUploadFile);
      const resumeText = isResume && Number.isFinite(pendingUpload.uploadedBytes)
        ? ' · resume at ' + formatBytes(pendingUpload.uploadedBytes)
        : '';
      els.uploadFile.innerHTML = '<strong>' + escapeHtml(isResume ? 'Ready to resume' : selectedUploadFile.name) + '</strong><span class="muted">' + escapeHtml(isResume ? selectedUploadFile.name : '') + (isResume ? ' · ' : '') + formatBytes(selectedUploadFile.size) + ' · ' + escapeHtml(selectedUploadFile.type || 'application/octet-stream') + resumeText + '</span>';
      return;
    }

    if (pendingUpload) {
      els.uploadFile.innerHTML = '<strong>Resume previous upload</strong><span class="muted">' + escapeHtml(pendingUpload.fileName) + ' · ' + formatBytes(pendingUpload.fileSize) + ' · choose the same file again</span>';
      return;
    }

    els.uploadFile.textContent = 'Choose one file to upload.';
  }

  function renderBrowserDataLine() {
    if (!pendingUpload) {
      els.browserDataLine.textContent = 'Browser resume data: none.';
      return;
    }
    els.browserDataLine.textContent = 'Browser resume data: ' + formatBytes(JSON.stringify(pendingUpload).length) + ' for ' + pendingUpload.fileName + '.';
  }

  function restorePendingForFile(file) {
    if (!pendingUpload || pendingUpload.fingerprint !== uploadFingerprint(file)) return false;
    currentUpload = Object.assign({}, pendingUpload);
    if (pendingUpload.speedMode === 'normal' || pendingUpload.speedMode === 'faster' || pendingUpload.speedMode === 'max') {
      els.uploadSpeedSelect.value = pendingUpload.speedMode;
    }
    updateProgress(file.name, pendingUpload.uploadedBytes || 0, file.size, 0, null);
    log('Previous upload found. Continue from ' + formatBytes(pendingUpload.uploadedBytes || 0) + '.');
    return true;
  }

  function isStaleUploadError(error) {
    return error && (error.status === 404 || error.status === 410);
  }

  function setUploadFile(file) {
    selectedUploadFile = file || null;
    currentUpload = null;
    if (!file) {
      renderUploadFile();
      updateUploadControls();
      return;
    }
    if (!restorePendingForFile(file) && pendingUpload) {
      log('Selected file does not match the remembered upload. Choose the previous file to resume, or cancel it.');
    }
    renderUploadFile();
    updateUploadControls();
  }

  async function createOrRecoverUpload(file) {
    const fingerprint = uploadFingerprint(file);
    return api('/api/uploads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token,
        fileName: file.name,
        fileSize: file.size,
        mimeType: file.type || 'application/octet-stream',
        fingerprint
      })
    });
  }

  async function createOrRecoverUploadV2(file) {
    const fingerprint = uploadFingerprint(file);
    return api('/api/uploads-v2', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hotdrop-upload-protocol': '2'
      },
      body: JSON.stringify({
        token,
        fileName: file.name,
        fileSize: file.size,
        mimeType: file.type || 'application/octet-stream',
        fingerprint
      })
    });
  }

  async function upload(resumeOnly = false) {
    if (!selectedUploadFile) return;
    isUploading = true;
    cancelRequested = false;
    uploadSpeedSamples = [];
    updateUploadControls();
    abortController = new AbortController();
    await requestWakeLock();

    try {
      const speedMode = els.uploadSpeedSelect.value;
      if (currentUpload && currentUpload.protocolVersion === 1) {
        await uploadSequential(resumeOnly);
      } else if (currentUpload && currentUpload.protocolVersion === 2) {
        await uploadParallel(resumeOnly, speedMode === 'max' ? 4 : 2);
      } else if (speedMode === 'normal') {
        await uploadSequential(resumeOnly);
      } else {
        await uploadParallel(resumeOnly, speedMode === 'max' ? 4 : 2);
      }
    } catch (error) {
      if (error.name === 'AbortError') {
        log(cancelRequested ? 'Upload canceled.' : 'Upload paused.');
      } else {
        log(error.message);
      }
    } finally {
      if (cancelRequested) {
        currentUpload = null;
      }
      abortController = null;
      isUploading = false;
      cancelRequested = false;
      await releaseWakeLock();
      updateUploadControls();
    }
  }

  async function uploadSequential(resumeOnly) {
    if (!currentUpload || currentUpload.protocolVersion !== 1) {
      currentUpload = Object.assign(await createOrRecoverUpload(selectedUploadFile), { protocolVersion: 1 });
      savePendingUpload(selectedUploadFile, currentUpload);
    }
    let status;
    try {
      status = await api('/api/uploads/' + encodeURIComponent(currentUpload.uploadId) + '/status?token=' + encodeURIComponent(token));
    } catch (error) {
      if (!isStaleUploadError(error)) throw error;
      currentUpload = Object.assign(await createOrRecoverUpload(selectedUploadFile), { protocolVersion: 1 });
      savePendingUpload(selectedUploadFile, currentUpload);
      status = await api('/api/uploads/' + encodeURIComponent(currentUpload.uploadId) + '/status?token=' + encodeURIComponent(token));
    }
    let offset = status.uploadedBytes;
    savePendingUpload(selectedUploadFile, currentUpload, { uploadedBytes: offset });
    if (resumeOnly) log('Resuming from ' + formatBytes(offset) + '.');

    while (offset < selectedUploadFile.size && abortController && !abortController.signal.aborted) {
      const nextOffset = Math.min(offset + chunkSize, selectedUploadFile.size);
      const blob = selectedUploadFile.slice(offset, nextOffset);
      const result = await uploadChunk(currentUpload.uploadId, blob, offset, selectedUploadFile.size);
      offset = result.uploadedBytes;
      savePendingUpload(selectedUploadFile, currentUpload, { uploadedBytes: offset });
      updateProgressFromSamples(selectedUploadFile.name, offset, selectedUploadFile.size);
    }

    if (offset >= selectedUploadFile.size) {
      log('Upload complete.');
      currentUpload = null;
      clearPendingUpload();
    }
  }

  async function uploadParallel(resumeOnly, workers) {
    if (!currentUpload || currentUpload.protocolVersion !== 2) {
      currentUpload = await createOrRecoverUploadV2(selectedUploadFile);
      savePendingUpload(selectedUploadFile, currentUpload);
    }
    let status;
    try {
      status = await api('/api/uploads-v2/' + encodeURIComponent(currentUpload.uploadId) + '/status?token=' + encodeURIComponent(token));
    } catch (error) {
      if (!isStaleUploadError(error)) throw error;
      currentUpload = await createOrRecoverUploadV2(selectedUploadFile);
      savePendingUpload(selectedUploadFile, currentUpload);
      status = await api('/api/uploads-v2/' + encodeURIComponent(currentUpload.uploadId) + '/status?token=' + encodeURIComponent(token));
    }
    currentUpload = Object.assign({}, currentUpload, status);
    chunkSize = currentUpload.chunkSize;
    savePendingUpload(selectedUploadFile, currentUpload, {
      uploadedBytes: status.uploadedBytes,
      completedChunks: status.completedChunks || []
    });

    const completed = new Set(currentUpload.completedChunks || []);
    if (resumeOnly) log('Resuming ' + completed.size + ' completed chunks.');
    if (completed.size >= currentUpload.totalChunks) {
      log('Upload complete.');
      currentUpload = null;
      clearPendingUpload();
      return;
    }

    const queue = [];
    for (let index = 0; index < currentUpload.totalChunks; index += 1) {
      if (!completed.has(index)) queue.push(index);
    }

    const inFlight = new Map();
    let completedBytes = bytesForCompletedChunks(completed, currentUpload.totalChunks, currentUpload.chunkSize, selectedUploadFile.size);

    async function runWorker() {
      while (queue.length > 0 && abortController && !abortController.signal.aborted) {
        const chunkIndex = queue.shift();
        const start = chunkIndex * currentUpload.chunkSize;
        const end = Math.min(start + currentUpload.chunkSize, selectedUploadFile.size);
        const blob = selectedUploadFile.slice(start, end);
        const result = await uploadChunkV2(currentUpload.uploadId, chunkIndex, blob, selectedUploadFile.size, inFlight, () => completedBytes);
        completed.add(chunkIndex);
        inFlight.delete(chunkIndex);
        syncCompletedChunks(result.completedChunks, completed);
        completedBytes = bytesForCompletedChunks(completed, currentUpload.totalChunks, currentUpload.chunkSize, selectedUploadFile.size);
        savePendingUpload(selectedUploadFile, currentUpload, {
          uploadedBytes: completedBytes,
          completedChunks: Array.from(completed)
        });
        updateProgressFromSamples(selectedUploadFile.name, completedBytes + sumMap(inFlight), selectedUploadFile.size);
      }
    }

    try {
      await Promise.all(Array.from({ length: Math.min(workers, queue.length) }, () => runWorker()));
    } catch (error) {
      if (abortController) abortController.abort();
      throw error;
    }

    const finalStatus = await api('/api/uploads-v2/' + encodeURIComponent(currentUpload.uploadId) + '/status?token=' + encodeURIComponent(token));
    if (finalStatus.complete) {
      log('Upload complete.');
      currentUpload = null;
      clearPendingUpload();
    } else if (!abortController || abortController.signal.aborted) {
      throw Object.assign(new Error('Upload paused.'), { name: 'AbortError' });
    } else {
      throw new Error('Parallel upload stopped before all chunks completed.');
    }
  }

  function uploadChunk(uploadId, blob, offset, totalSize) {
    return new Promise((resolve, reject) => {
      if (!abortController || abortController.signal.aborted) {
        reject(Object.assign(new Error('Upload paused.'), { name: 'AbortError' }));
        return;
      }
      const xhr = new XMLHttpRequest();
      xhr.open('PATCH', '/api/uploads/' + encodeURIComponent(uploadId) + '?token=' + encodeURIComponent(token));
      xhr.setRequestHeader('x-hotdrop-token', token);
      xhr.setRequestHeader('x-hotdrop-auth', authToken);
      xhr.setRequestHeader('Upload-Offset', String(offset));
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      xhr.upload.onprogress = (event) => {
        if (!event.lengthComputable) return;
        const uploaded = offset + event.loaded;
        updateProgressFromSamples(selectedUploadFile.name, uploaded, totalSize);
      };
      xhr.onload = () => {
        const data = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300 && data.ok) resolve(data);
        else reject(new Error(data.error || xhr.statusText));
      };
      xhr.onerror = () => reject(new Error('Network error during upload.'));
      xhr.onabort = () => reject(Object.assign(new Error('Upload paused.'), { name: 'AbortError' }));
      abortController.signal.addEventListener('abort', () => xhr.abort(), { once: true });
      xhr.send(blob);
    });
  }

  function uploadChunkV2(uploadId, chunkIndex, blob, totalSize, inFlight, getCompletedBytes) {
    return new Promise((resolve, reject) => {
      if (!abortController || abortController.signal.aborted) {
        reject(Object.assign(new Error('Upload paused.'), { name: 'AbortError' }));
        return;
      }
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', '/api/uploads-v2/' + encodeURIComponent(uploadId) + '/chunks/' + chunkIndex + '?token=' + encodeURIComponent(token));
      xhr.setRequestHeader('x-hotdrop-token', token);
      xhr.setRequestHeader('x-hotdrop-auth', authToken);
      xhr.setRequestHeader('x-hotdrop-upload-protocol', '2');
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      xhr.upload.onprogress = (event) => {
        if (!event.lengthComputable) return;
        inFlight.set(chunkIndex, event.loaded);
        updateProgressFromSamples(selectedUploadFile.name, getCompletedBytes() + sumMap(inFlight), totalSize);
      };
      xhr.onload = () => {
        const data = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300 && data.ok) resolve(data);
        else reject(new Error(data.error || xhr.statusText));
      };
      xhr.onerror = () => reject(new Error('Network error during parallel upload.'));
      xhr.onabort = () => reject(Object.assign(new Error('Upload paused.'), { name: 'AbortError' }));
      abortController.signal.addEventListener('abort', () => xhr.abort(), { once: true });
      xhr.send(blob);
    });
  }

  function pauseUpload() {
    if (abortController) abortController.abort();
  }

  async function cancelUpload() {
    const uploadToCancel = currentUpload || pendingUpload;
    cancelRequested = true;
    if (abortController) abortController.abort();
    if (!uploadToCancel) {
      log('Upload canceled.');
      updateUploadControls();
      return;
    }
    try {
      const path = uploadToCancel.protocolVersion === 2
        ? '/api/uploads-v2/' + encodeURIComponent(uploadToCancel.uploadId) + '/cancel?token=' + encodeURIComponent(token)
        : '/api/uploads/' + encodeURIComponent(uploadToCancel.uploadId) + '/cancel?token=' + encodeURIComponent(token);
      await cancelApi(path);
      currentUpload = null;
      clearPendingUpload();
      log('Upload canceled.');
      updateProgress(selectedUploadFile ? selectedUploadFile.name : uploadToCancel.fileName || 'Upload', 0, selectedUploadFile ? selectedUploadFile.size : uploadToCancel.fileSize || 0, 0, null);
    } catch (error) {
      log(error.message);
    } finally {
      updateUploadControls();
    }
  }

  function clearBrowserResumeData() {
    if (isUploading) return;
    currentUpload = null;
    clearPendingUpload();
    log('Browser resume data cleared.');
  }

  async function cancelApi(path) {
    const response = await fetch(path, { method: 'POST', headers: authHeaders() });
    if (response.status === 404 || response.status === 410) {
      return;
    }
    const data = await response.json().catch(() => ({ ok: false, error: response.statusText }));
    if (!response.ok || data.ok === false) {
      throw new Error(data.error || response.statusText);
    }
  }

  function updateUploadControls() {
    const hasFile = Boolean(selectedUploadFile);
    const hasPending = Boolean(pendingUpload);
    const pendingMismatch = hasFile && hasPending && pendingUpload.fingerprint !== uploadFingerprint(selectedUploadFile);
    els.uploadButton.disabled = !hasFile || isUploading || pendingMismatch;
    els.resumeButton.disabled = !hasFile || isUploading || pendingMismatch;
    els.pauseButton.disabled = !isUploading;
    els.cancelButton.disabled = !currentUpload && !isUploading && !hasPending;
    els.clearBrowserDataButton.disabled = isUploading || !hasPending;
    els.uploadSpeedSelect.disabled = isUploading;
    els.downloadButton.disabled = !outgoingFile || isUploading;
    els.copyLinkButton.disabled = !outgoingFile || isUploading;
  }

  function updateProgressFromSamples(name, transferred, total) {
    const now = performance.now();
    uploadSpeedSamples.push({ time: now, bytes: transferred });
    const cutoff = now - 30000;
    while (uploadSpeedSamples.length > 2 && uploadSpeedSamples[1].time < cutoff) {
      uploadSpeedSamples.shift();
    }
    const first = uploadSpeedSamples[0];
    const seconds = Math.max((now - first.time) / 1000, 0.001);
    const speed = Math.max(transferred - first.bytes, 0) / seconds;
    const eta = speed > 0 ? (total - transferred) / speed : null;
    updateProgress(name, transferred, total, speed, eta);
  }

  function bytesForCompletedChunks(completed, totalChunks, size, totalSize) {
    let bytes = 0;
    for (const chunkIndex of completed) {
      const start = chunkIndex * size;
      bytes += Math.max(0, Math.min(size, totalSize - start));
    }
    return bytes;
  }

  function syncCompletedChunks(list, completed) {
    for (const chunkIndex of list || []) {
      completed.add(chunkIndex);
    }
  }

  function sumMap(map) {
    let total = 0;
    for (const value of map.values()) total += value;
    return total;
  }

  async function requestWakeLock() {
    if (!('wakeLock' in navigator)) {
      return;
    }
    try {
      wakeLock = await navigator.wakeLock.request('screen');
    } catch (error) {
      wakeLock = null;
    }
  }

  async function releaseWakeLock() {
    if (!wakeLock) return;
    try {
      await wakeLock.release();
    } catch {
      // Already released by the browser.
    } finally {
      wakeLock = null;
    }
  }

  function updateProgress(name, transferred, total, speed, eta) {
    const percent = total > 0 ? Math.min(100, (transferred / total) * 100) : 0;
    els.transferName.innerHTML = '<strong>' + escapeHtml(name) + '</strong><span class="muted">' + formatBytes(transferred) + ' / ' + formatBytes(total) + '</span>';
    els.progressBar.style.width = percent.toFixed(2) + '%';
    els.progressMetric.textContent = percent.toFixed(1) + '%';
    els.speedMetric.textContent = formatSpeed(speed);
    els.etaMetric.textContent = eta == null ? '--' : formatDuration(eta);
  }

  function log(message) {
    setMessage(message);
  }

  function setMessage(message) {
    els.transferMessage.textContent = message || '';
  }

  function formatBytes(value) {
    if (!Number.isFinite(value)) return '--';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let size = value;
    let index = 0;
    while (size >= 1024 && index < units.length - 1) {
      size /= 1024;
      index += 1;
    }
    return size.toFixed(index === 0 ? 0 : 1) + ' ' + units[index];
  }

  function formatSpeed(value) {
    if (!value) return '0 MB/s';
    return (value / 1024 / 1024).toFixed(2) + ' MB/s';
  }

  function formatDuration(seconds) {
    if (!Number.isFinite(seconds)) return '--';
    const rounded = Math.max(0, Math.round(seconds));
    const days = Math.floor(rounded / 86400);
    if (days > 0) return days + 'd ' + Math.floor((rounded % 86400) / 3600) + 'h';
    const minutes = Math.floor(rounded / 60);
    const remainingSeconds = rounded % 60;
    return minutes > 0 ? minutes + 'm ' + remainingSeconds + 's' : remainingSeconds + 's';
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[char]));
  }

  pendingUpload = readPendingUpload();

  els.loginButton.addEventListener('click', login);
  els.passwordInput.addEventListener('keydown', (event) => { if (event.key === 'Enter') login(); });
  els.downloadButton.addEventListener('click', download);
  els.copyLinkButton.addEventListener('click', copyDirectLink);
  els.uploadInput.addEventListener('change', () => setUploadFile(els.uploadInput.files[0]));
  els.uploadButton.addEventListener('click', () => upload(false));
  els.resumeButton.addEventListener('click', () => upload(true));
  els.pauseButton.addEventListener('click', pauseUpload);
  els.cancelButton.addEventListener('click', cancelUpload);
  els.clearBrowserDataButton.addEventListener('click', clearBrowserResumeData);
  document.addEventListener('visibilitychange', () => {
    if (isUploading && document.visibilityState === 'visible') {
      requestWakeLock();
    }
  });

  if (authToken) {
    showAuthed();
    refresh();
  }
  setInterval(refresh, 3500);
})();
</script>
</body>
</html>`;
}
