import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import express, { NextFunction, Request, Response } from 'express';
import mime from 'mime-types';
import selfsigned from 'selfsigned';
import { renderAndroidPage } from './androidPage';
import { parseRangeHeader } from './range';
import { sanitizeFileName, uniqueDestinationPath, validateUploadOffset } from './uploadProtocol';
import type {
  ApiErrorResponse,
  CacheSummary,
  LogLevel,
  OutgoingQueueItem,
  PublicFileMetadata,
  SelectedFile,
  ServerStatus,
  SessionInfoResponse,
  StartServerOptions,
  TransferDirection,
  TransferPhase,
  TransferSnapshot,
  UploadCreateRequest,
  UploadCreateResponse,
  UploadStatusResponse,
  UploadV2CreateResponse,
  UploadV2StatusResponse
} from '../shared/types';

const RESUME_SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const IDLE_TIMEOUT_MS = RESUME_SESSION_TTL_MS;
const AUTH_TOKEN_TTL_MS = RESUME_SESSION_TTL_MS;
const MAX_JSON_BYTES = '1mb';
const SPEED_WINDOW_MS = 30 * 1000;
const STREAM_HIGH_WATER_MARK = 4 * 1024 * 1024;
const FSYNC_INTERVAL_BYTES = 512 * 1024 * 1024;
const MAX_LOGIN_ATTEMPTS = 5;
const LOGIN_LOCKOUT_MS = 30_000;
const FASTER_UPLOAD_WORKERS = 2;
const MAX_UPLOAD_WORKERS = 4;
const UPLOAD_RESUME_FILE = '.hotdrop-resume.json';

interface AuthSession {
  expiresAt: number;
  clientIp: string;
}

interface UploadSession {
  id: string;
  safeFileName: string;
  originalFileName: string;
  fileSize: number;
  mimeType: string;
  fingerprint: string;
  tempPath: string;
  uploadedBytes: number;
  complete: boolean;
  savedPath?: string;
  savedFileName?: string;
  lastFlushedBytes: number;
  createdAt: number;
  updatedAt: number;
}

interface UploadV2Session {
  id: string;
  safeFileName: string;
  originalFileName: string;
  fileSize: number;
  mimeType: string;
  fingerprint: string;
  tempPath: string;
  chunkSize: number;
  totalChunks: number;
  completedChunks: Set<number>;
  inFlightBytes: Map<number, number>;
  complete: boolean;
  finalizing: boolean;
  savedPath?: string;
  savedFileName?: string;
  lastFlushedBytes: number;
  createdAt: number;
  updatedAt: number;
}

interface PersistedUploadSession {
  id: string;
  safeFileName: string;
  originalFileName: string;
  fileSize: number;
  mimeType: string;
  fingerprint: string;
  tempPath: string;
  uploadedBytes: number;
  lastFlushedBytes: number;
  createdAt: number;
  updatedAt: number;
}

interface PersistedUploadV2Session {
  id: string;
  safeFileName: string;
  originalFileName: string;
  fileSize: number;
  mimeType: string;
  fingerprint: string;
  tempPath: string;
  chunkSize: number;
  totalChunks: number;
  completedChunks: number[];
  lastFlushedBytes: number;
  createdAt: number;
  updatedAt: number;
}

interface PersistedUploadState {
  version: 1;
  uploads: PersistedUploadSession[];
  uploadsV2: PersistedUploadV2Session[];
}

interface RuntimeState {
  status: ServerStatus;
  sessionToken: string;
  serverUrl: string;
  idleRemainingMs: number;
  connectedClientIp: string;
  transfer: TransferSnapshot;
  encryptionEnabled: boolean;
  encryptionAvailable: boolean;
  encryptionNote: string;
  chunkSize: number;
}

interface BeginTransferOptions {
  key: string;
  direction: TransferDirection;
  fileName: string;
  fileSize: number;
  transferredBytes: number;
  targetBytes: number;
  clientIp: string;
  socket: net.Socket;
  route: string;
  rangeInfo: string;
  resumable: boolean;
}

export class HotDropServer extends EventEmitter {
  readonly sessionToken = crypto.randomBytes(32).toString('hex');
  readonly idleTimeoutMs = IDLE_TIMEOUT_MS;
  readonly encryptionAvailable = true;
  readonly encryptionNote = 'Self-signed TLS. Tap Advanced → Proceed on Android to trust once.';

  private readonly app = express();
  private readonly sockets = new Set<net.Socket>();
  private tls: { key: string; cert: string } | null = null;
  private readonly authSessions = new Map<string, AuthSession>();
  private readonly uploads = new Map<string, UploadSession>();
  private readonly uploadsV2 = new Map<string, UploadV2Session>();
  private readonly loginAttempts = new Map<string, { count: number; lockedUntil: number }>();
  private readonly hostName = os.hostname();
  private httpServer: http.Server | null = null;
  private idleTimer: NodeJS.Timeout | null = null;
  private status: ServerStatus = 'stopped';
  private connectedClientIp = '';
  private lockedClientIp = '';
  private activeTransferKey = '';
  private readonly activeTransferSockets = new Set<net.Socket>();
  private readonly canceledDownloadFileIds = new Set<string>();
  private readonly canceledUploadIds = new Set<string>();
  private transferStartedAt = 0;
  private transferBaseBytes = 0;
  private transferTargetBytes = 0;
  private lastProgressEmit = 0;
  private lastActivityAt = Date.now();
  private stopped = false;
  private speedSamples: Array<{ time: number; bytes: number }> = [];
  private persistQueue: Promise<void> = Promise.resolve();

  private transfer: TransferSnapshot = createIdleTransfer();
  private readonly requestedEncryptionEnabled: boolean;
  private readonly chunkSize: number;

  constructor(
    private readonly options: StartServerOptions,
    private getOutgoingFiles: () => SelectedFile[]
  ) {
    super();
    this.requestedEncryptionEnabled = options.encryptionEnabled;
    this.options.encryptionEnabled = true;
    this.chunkSize = options.chunkSize ?? 32 * 1024 * 1024;
    this.configureApp();
  }

  async start(): Promise<void> {
    if (this.httpServer) {
      return;
    }

    await fsp.mkdir(this.options.receiveFolder, { recursive: true });
    await this.loadUploadResumeState();

    // Generate a self-signed cert for the current LAN IP (takes ~200ms, one-time)
    const notAfterDate = new Date();
    notAfterDate.setFullYear(notAfterDate.getFullYear() + 1);
    const pems = await selfsigned.generate(
      [{ name: 'commonName', value: this.options.selectedIp }],
      {
        keySize: 2048,
        notAfterDate,
        algorithm: 'sha256',
        extensions: [
          {
            name: 'subjectAltName',
            altNames: [{ type: 7, ip: this.options.selectedIp }],
          },
        ],
      }
    );
    this.tls = { key: pems.private, cert: pems.cert };

    this.httpServer = https.createServer(
      { key: this.tls.key, cert: this.tls.cert },
      this.app
    ) as unknown as http.Server;
    this.httpServer.requestTimeout = 0;
    this.httpServer.keepAliveTimeout = 120_000;
    this.httpServer.headersTimeout = 125_000;
    this.httpServer.on('connection', (socket) => {
      socket.setNoDelay(true);
      this.sockets.add(socket);
      socket.on('close', () => this.sockets.delete(socket));
    });

    await new Promise<void>((resolve, reject) => {
      this.httpServer?.once('error', reject);
      this.httpServer?.listen(this.options.port, '0.0.0.0', () => {
        this.httpServer?.off('error', reject);
        const address = this.httpServer?.address();
        if (address && typeof address === 'object') {
          this.options.port = address.port;
        }
        resolve();
      });
    });

    this.status = 'running';
    this.touch();
    this.log('success', `Server running at https://${this.options.selectedIp}:${this.options.port}`);
    this.log('info', this.encryptionNote);
    this.emitState();
  }

  async stop(reason = 'Server stopped.'): Promise<void> {
    if (this.stopped) {
      return;
    }
    this.stopped = true;

    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }

    for (const socket of this.sockets) {
      socket.destroy();
    }
    this.sockets.clear();

    if (this.httpServer) {
      await new Promise<void>((resolve) => {
        this.httpServer?.close(() => resolve());
      });
      this.httpServer = null;
    }

    await this.persistUploadResumeState();

    this.status = 'stopped';
    this.activeTransferKey = '';
    this.transfer = {
      ...this.transfer,
      active: false,
      phase: this.transfer.phase === 'transferring' ? 'canceled' : this.transfer.phase,
      updatedAt: Date.now()
    };
    this.log('info', reason);
    this.emitState();
    this.emit('stopped');
  }

  setOutgoingFile(getter: () => SelectedFile | null): void {
    this.getOutgoingFiles = () => {
      const file = getter();
      return file ? [file] : [];
    };
    this.canceledDownloadFileIds.clear();
    if (!this.transfer.active) {
      this.transfer = createIdleTransfer();
    }
    this.emitState();
  }

  setOutgoingFiles(getter: () => SelectedFile[]): void {
    this.getOutgoingFiles = getter;
    this.canceledDownloadFileIds.clear();
    if (!this.transfer.active) {
      this.transfer = createIdleTransfer();
    }
    this.emitState();
  }

  setReceiveFolder(receiveFolder: string): void {
    this.options.receiveFolder = receiveFolder;
    this.emitState();
  }

  async cancelActiveTransfer(reason = 'Transfer canceled from Mac app.'): Promise<boolean> {
    const transferKey = this.activeTransferKey;
    if (!transferKey) {
      return false;
    }

    const socketsToDestroy = [...this.activeTransferSockets];
    if (transferKey.startsWith('download:')) {
      const fileId = transferKey.slice('download:'.length);
      this.canceledDownloadFileIds.add(fileId);
    } else if (transferKey.startsWith('upload:')) {
      const uploadId = transferKey.slice('upload:'.length);
      this.canceledUploadIds.add(uploadId);
      const upload = this.uploads.get(uploadId);
      if (upload && !upload.complete) {
        await fsp.rm(upload.tempPath, { force: true });
        this.uploads.delete(uploadId);
        await this.persistUploadResumeState();
      }
    } else if (transferKey.startsWith('upload-v2:')) {
      const uploadId = transferKey.slice('upload-v2:'.length);
      this.canceledUploadIds.add(uploadId);
      const upload = this.uploadsV2.get(uploadId);
      if (upload && !upload.complete) {
        await fsp.rm(upload.tempPath, { force: true });
        this.uploadsV2.delete(uploadId);
        await this.persistUploadResumeState();
      }
    }

    this.finishTransfer('canceled', this.transfer.transferredBytes, reason);
    this.clearTransferSnapshot();
    for (const socket of socketsToDestroy) {
      socket.destroy();
    }
    this.log('info', reason);
    return true;
  }

  async pauseActiveTransfer(reason = 'Android upload paused from Mac app.'): Promise<boolean> {
    const transferKey = this.activeTransferKey;
    if (!transferKey.startsWith('upload:') && !transferKey.startsWith('upload-v2:')) {
      return false;
    }

    const socketsToDestroy = [...this.activeTransferSockets];
    if (transferKey.startsWith('upload:')) {
      const uploadId = transferKey.slice('upload:'.length);
      const upload = this.uploads.get(uploadId);
      if (upload && !upload.complete) {
        upload.uploadedBytes = await this.readTempSize(upload).catch(() => upload.uploadedBytes);
        upload.updatedAt = Date.now();
        await this.persistUploadResumeState();
      }
    } else {
      const uploadId = transferKey.slice('upload-v2:'.length);
      const upload = this.uploadsV2.get(uploadId);
      if (upload && !upload.complete) {
        upload.inFlightBytes.clear();
        upload.updatedAt = Date.now();
        await this.persistUploadResumeState();
      }
    }

    this.finishTransfer('paused', this.transfer.transferredBytes, reason);
    for (const socket of socketsToDestroy) {
      socket.destroy();
    }
    this.log('info', reason);
    return true;
  }

  clearTransferSnapshot(): boolean {
    if (this.transfer.active || this.transfer.phase === 'idle') {
      return false;
    }

    this.transfer = createIdleTransfer();
    this.activeTransferKey = '';
    this.activeTransferSockets.clear();
    if (this.status === 'error') {
      this.status = 'running';
    }
    this.emitState();
    return true;
  }

  getCacheSummary(): CacheSummary {
    const uploads = [...this.uploads.values()].filter((upload) => !upload.complete);
    const uploadsV2 = [...this.uploadsV2.values()].filter((upload) => !upload.complete);
    const payload: PersistedUploadState = {
      version: 1,
      uploads: uploads.map((upload): PersistedUploadSession => ({
        id: upload.id,
        safeFileName: upload.safeFileName,
        originalFileName: upload.originalFileName,
        fileSize: upload.fileSize,
        mimeType: upload.mimeType,
        fingerprint: upload.fingerprint,
        tempPath: upload.tempPath,
        uploadedBytes: upload.uploadedBytes,
        lastFlushedBytes: upload.lastFlushedBytes,
        createdAt: upload.createdAt,
        updatedAt: upload.updatedAt
      })),
      uploadsV2: uploadsV2.map((upload): PersistedUploadV2Session => ({
        id: upload.id,
        safeFileName: upload.safeFileName,
        originalFileName: upload.originalFileName,
        fileSize: upload.fileSize,
        mimeType: upload.mimeType,
        fingerprint: upload.fingerprint,
        tempPath: upload.tempPath,
        chunkSize: upload.chunkSize,
        totalChunks: upload.totalChunks,
        completedChunks: completedChunkList(upload),
        lastFlushedBytes: upload.lastFlushedBytes,
        createdAt: upload.createdAt,
        updatedAt: upload.updatedAt
      }))
    };

    return {
      pendingUploads: uploads.length + uploadsV2.length,
      recoverableBytes: uploads.reduce((total, upload) => total + upload.uploadedBytes, 0) +
        uploadsV2.reduce((total, upload) => total + completedBytes(upload), 0),
      metadataBytes: payload.uploads.length || payload.uploadsV2.length
        ? Buffer.byteLength(JSON.stringify(payload), 'utf8')
        : 0,
      partialFiles: uploads.length + uploadsV2.length
    };
  }

  async clearUploadResumeData(): Promise<CacheSummary> {
    if (this.activeTransferKey) {
      throw new Error('Stop or pause the active transfer before clearing partial files.');
    }

    const tempPaths = [
      ...[...this.uploads.values()].filter((upload) => !upload.complete).map((upload) => upload.tempPath),
      ...[...this.uploadsV2.values()].filter((upload) => !upload.complete).map((upload) => upload.tempPath)
    ];
    for (const tempPath of tempPaths) {
      await fsp.rm(tempPath, { force: true });
    }
    this.uploads.clear();
    this.uploadsV2.clear();
    this.canceledUploadIds.clear();
    await fsp.rm(this.uploadResumePath(), { force: true });
    if (!this.transfer.active && this.transfer.direction === 'upload' && this.transfer.phase !== 'idle') {
      this.transfer = createIdleTransfer();
    }
    this.log('info', 'Cleared HotDrop upload resume metadata and partial files.');
    this.emitState();
    return this.getCacheSummary();
  }

  get serverUrl(): string {
    return `https://${this.options.selectedIp}:${this.options.port}/?token=${this.sessionToken}`;
  }

  getRuntimeState(): RuntimeState {
    return {
      status: this.transfer.active ? 'transferring' : this.status,
      sessionToken: this.sessionToken,
      serverUrl: this.status === 'stopped' ? '' : this.serverUrl,
      idleRemainingMs: this.getIdleRemainingMs(),
      connectedClientIp: this.connectedClientIp,
      transfer: this.transfer,
      encryptionEnabled: false,
      encryptionAvailable: this.encryptionAvailable,
      encryptionNote: this.encryptionNote,
      chunkSize: this.chunkSize
    };
  }

  private configureApp(): void {
    this.app.disable('x-powered-by');
    this.app.set('trust proxy', false);

    this.app.use((req, res, next) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('X-Frame-Options', 'DENY');
      next();
    });

    this.app.use(express.json({ limit: MAX_JSON_BYTES, type: 'application/json' }));

    this.app.use((req, res, next) => {
      if (!isStateChangingMethod(req.method) || isSameOriginRequest(req)) {
        next();
        return;
      }
      jsonError(res, 403, 'Cross-origin requests are blocked.');
    });

    this.app.get('/', (_req, res) => {
      const nonce = crypto.randomBytes(16).toString('base64');
      res.setHeader('Content-Security-Policy', [
        "default-src 'self'",
        "base-uri 'none'",
        "object-src 'none'",
        "frame-ancestors 'none'",
        "img-src 'self' data:",
        `style-src 'nonce-${nonce}'`,
        `script-src 'nonce-${nonce}'`,
        "connect-src 'self'",
        "form-action 'none'"
      ].join('; '));
      res.type('html').send(renderAndroidPage(nonce));
    });

    this.app.get('/ping', (_req, res) => {
      res.json({ ok: true, appName: 'HotDrop' });
    });

    this.app.post('/api/login', (req, res) => this.handleLogin(req, res));

    this.app.use('/api', (req, res, next) => this.requireAuth(req, res, next));

    this.app.get('/api/session', (req, res) => this.handleSession(req, res));
    this.app.get('/api/outgoing-file', (_req, res) => this.handleOutgoingFile(res));
    this.app.get('/api/outgoing-files', (_req, res) => this.handleOutgoingFiles(res));
    this.app.head('/api/download/:fileId', (req, res) => this.handleDownloadHead(req, res));
    this.app.get('/api/download/:fileId', (req, res) => this.handleDownloadGet(req, res));
    this.app.post('/api/uploads', (req, res) => this.handleCreateUpload(req, res));
    this.app.get('/api/uploads/:uploadId/status', (req, res) => this.handleUploadStatus(req, res));
    this.app.patch('/api/uploads/:uploadId', (req, res) => this.handleUploadPatch(req, res));
    this.app.post('/api/uploads/:uploadId/cancel', (req, res) => this.handleUploadCancel(req, res));
    this.app.post('/api/uploads-v2', (req, res) => this.handleCreateUploadV2(req, res));
    this.app.get('/api/uploads-v2/:uploadId/status', (req, res) => this.handleUploadV2Status(req, res));
    this.app.put('/api/uploads-v2/:uploadId/chunks/:chunkIndex', (req, res) => this.handleUploadV2Chunk(req, res));
    this.app.post('/api/uploads-v2/:uploadId/cancel', (req, res) => this.handleUploadV2Cancel(req, res));
    this.app.post('/api/stop', (req, res) => this.handleStop(req, res));

    this.app.use((err: unknown, _req: Request, res: Response<ApiErrorResponse>, _next: NextFunction) => {
      const message = err instanceof Error ? err.message : 'Unexpected server error.';
      this.log('error', message);
      res.status(500).json({ ok: false, error: message });
    });
  }

  private handleLogin(req: Request, res: Response): void {
    const clientIp = getClientIp(req);

    const attempts = this.loginAttempts.get(clientIp) ?? { count: 0, lockedUntil: 0 };
    if (attempts.lockedUntil > Date.now()) {
      const secsRemaining = Math.ceil((attempts.lockedUntil - Date.now()) / 1000);
      res.status(429).json({ ok: false, error: `Too many failed attempts. Try again in ${secsRemaining}s.` });
      return;
    }

    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!secureEqual(token, this.sessionToken)) {
      this.recordFailedLogin(clientIp, attempts);
      this.log('warn', `Rejected login with wrong token from ${clientIp}.`);
      res.status(401).json({ ok: false, error: 'Invalid session token.' });
      return;
    }

    if (!secureEqual(password, this.options.password)) {
      this.recordFailedLogin(clientIp, attempts);
      this.log('warn', `Rejected login with wrong password from ${clientIp}.`);
      res.status(401).json({ ok: false, error: 'Wrong password.' });
      return;
    }

    if (this.lockedClientIp && this.lockedClientIp !== clientIp) {
      if (this.activeTransferKey) {
        this.log('warn', `Rejected login from ${clientIp}; active transfer is locked to ${this.lockedClientIp}.`);
        res.status(403).json({ ok: false, error: 'Finish or pause the active transfer before reconnecting from another IP.' });
        return;
      }
      this.authSessions.clear();
      this.log('info', `Android client moved from ${this.lockedClientIp} to ${clientIp}; session relinked.`);
    }

    this.loginAttempts.delete(clientIp);
    const authToken = crypto.randomBytes(32).toString('hex');
    const expiresAt = Date.now() + AUTH_TOKEN_TTL_MS;
    this.authSessions.set(authToken, { expiresAt, clientIp });
    this.connectedClientIp = clientIp;
    this.lockedClientIp = clientIp;
    this.touch();
    this.log('success', `Android browser connected from ${clientIp}.`);

    res.cookie('hotdrop_auth', authToken, {
      httpOnly: true,
      secure: true,
      sameSite: 'strict',
      maxAge: AUTH_TOKEN_TTL_MS,
      path: '/'
    });
    res.json({ ok: true, authToken, expiresAt });
    this.emitState();
  }

  private recordFailedLogin(clientIp: string, attempts: { count: number; lockedUntil: number }): void {
    attempts.count += 1;
    if (attempts.count >= MAX_LOGIN_ATTEMPTS) {
      attempts.lockedUntil = Date.now() + LOGIN_LOCKOUT_MS;
      attempts.count = 0;
      this.log('warn', `IP ${clientIp} locked out for ${LOGIN_LOCKOUT_MS / 1000}s after ${MAX_LOGIN_ATTEMPTS} failed login attempts.`);
    }
    this.loginAttempts.set(clientIp, attempts);
  }

  private requireAuth(req: Request, res: Response, next: NextFunction): void {
    const token = this.readToken(req);
    if (!secureEqual(token, this.sessionToken)) {
      res.status(401).json({ ok: false, error: 'Invalid or missing session token.' });
      return;
    }

    const authToken = this.readAuthToken(req);
    const authSession = authToken ? this.authSessions.get(authToken) : undefined;
    const clientIp = getClientIp(req);

    if (!authSession || authSession.expiresAt < Date.now()) {
      if (authToken) {
        this.authSessions.delete(authToken);
      }
      res.status(401).json({ ok: false, error: 'Login expired. Enter the password again.' });
      return;
    }

    if (this.lockedClientIp && clientIp !== this.lockedClientIp && !isLoopbackIp(clientIp)) {
      if (this.activeTransferKey) {
        res.status(403).json({ ok: false, error: 'Finish or pause the active transfer before reconnecting from another IP.' });
        return;
      }
      const previousIp = this.lockedClientIp;
      this.authSessions.clear();
      this.authSessions.set(authToken, authSession);
      authSession.clientIp = clientIp;
      this.lockedClientIp = clientIp;
      this.connectedClientIp = clientIp;
      this.log('info', `Android client moved from ${previousIp} to ${clientIp}; existing login relinked.`);
    }

    authSession.expiresAt = Date.now() + AUTH_TOKEN_TTL_MS;
    this.connectedClientIp = authSession.clientIp;
    this.touch();
    next();
  }

  private handleSession(_req: Request, res: Response<SessionInfoResponse>): void {
    res.json({
      ok: true,
      appName: 'HotDrop',
      macDeviceName: this.hostName,
      status: this.getRuntimeState().status,
      selectedIp: this.options.selectedIp,
      port: this.options.port,
      encryptionEnabled: false,
      encryptionAvailable: this.encryptionAvailable,
      encryptionNote: this.encryptionNote,
      chunkSize: this.chunkSize,
      parallelUpload: {
        ok: true,
        modes: ['normal', 'faster', 'max'],
        fasterWorkers: FASTER_UPLOAD_WORKERS,
        maxWorkers: MAX_UPLOAD_WORKERS
      },
      idleRemainingMs: this.getIdleRemainingMs(),
      connectedClientIp: this.connectedClientIp
    });
  }

  private handleOutgoingFile(res: Response): void {
    const file = this.getOutgoingFiles()[0] ?? null;
    res.json({ ok: true, file: file ? toPublicFile(file) : null });
  }

  private handleOutgoingFiles(res: Response): void {
    const files = this.getOutgoingFiles().map((file, index): OutgoingQueueItem => ({
      ...toPublicFile(file),
      queueIndex: index
    }));
    res.json({ ok: true, files });
  }

  private handleDownloadHead(req: Request, res: Response): void {
    const file = this.validateOutgoingFile(paramValue(req.params.fileId), res);
    if (!file) {
      return;
    }

    this.setDownloadHeaders(res, file);
    res.setHeader('Content-Length', String(file.size));
    res.status(200).end();
  }

  private async handleDownloadGet(req: Request, res: Response): Promise<void> {
    const file = this.validateOutgoingFile(paramValue(req.params.fileId), res);
    if (!file) {
      return;
    }

    if (this.canceledDownloadFileIds.has(file.id)) {
      jsonError(res, 410, 'This download was canceled from the Mac app. Select the file again to re-enable it.');
      return;
    }

    if (this.activeTransferKey) {
      jsonError(res, 409, 'Another transfer is already active.');
      return;
    }

    const rangeResult = parseRangeHeader(req.headers.range, file.size);
    if (rangeResult.kind === 'unsatisfiable') {
      res.setHeader('Content-Range', `bytes */${file.size}`);
      res.status(416).end();
      return;
    }

    const range = rangeResult.kind === 'valid' ? rangeResult.range : { start: 0, end: Math.max(file.size - 1, 0) };
    const contentLength = file.size === 0 ? 0 : range.end - range.start + 1;
    const isPartial = rangeResult.kind === 'valid';
    const clientIp = getClientIp(req);
    let completed = false;

    this.setDownloadHeaders(res, file);
    res.status(isPartial ? 206 : 200);
    res.setHeader('Content-Length', String(contentLength));
    if (isPartial) {
      res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${file.size}`);
    }

    if (file.size === 0) {
      res.end();
      return;
    }

    this.beginTransfer({
      key: `download:${file.id}`,
      direction: 'download',
      fileName: file.name,
      fileSize: file.size,
      transferredBytes: range.start,
      targetBytes: range.end + 1,
      clientIp,
      socket: req.socket,
      route: 'GET /api/download/:fileId',
      rangeInfo: `${range.start}-${range.end}`,
      resumable: true
    });

    const transferKey = `download:${file.id}`;
    const stream = fs.createReadStream(file.path, {
      start: range.start,
      end: range.end,
      highWaterMark: STREAM_HIGH_WATER_MARK
    });
    let sent = 0;

    stream.on('data', (chunk: string | Buffer) => {
      sent += Buffer.byteLength(chunk);
      this.touch();
      this.updateTransfer(range.start + sent);
    });

    res.on('close', () => {
      if (!completed && !res.writableEnded && this.activeTransferKey === transferKey) {
        this.finishTransfer('canceled', range.start + sent, 'Download connection closed before completion.');
      }
    });

    try {
      await pipeline(stream, res);
      completed = true;
      if (this.activeTransferKey === transferKey) {
        this.finishTransfer('complete', range.start + sent);
        this.emit('download-complete', { fileId: file.id, fileName: file.name });
        this.log('success', `Downloaded ${file.name} to ${clientIp}.`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Download failed.';
      if (this.activeTransferKey === transferKey) {
        this.finishTransfer('error', range.start + sent, message);
        this.log('error', message);
      }
    } finally {
      this.activeTransferSockets.delete(req.socket);
    }
  }

  private async handleCreateUpload(req: Request<unknown, unknown, UploadCreateRequest>, res: Response<UploadCreateResponse | ApiErrorResponse>): Promise<void> {
    const body = req.body;
    const fileSize = Number(body.fileSize);
    if (!body.fileName || !Number.isSafeInteger(fileSize) || fileSize < 0) {
      jsonError(res, 400, 'Invalid upload metadata.');
      return;
    }

    if (fileSize > this.options.maxUploadSize) {
      jsonError(res, 413, `File too large. Maximum receive size is ${humanBytes(this.options.maxUploadSize)}.`);
      return;
    }

    await fsp.mkdir(this.options.receiveFolder, { recursive: true });

    const safeFileName = sanitizeFileName(body.fileName);
    const fingerprint = typeof body.fingerprint === 'string' && body.fingerprint.length <= 240
      ? body.fingerprint
      : `${safeFileName}:${fileSize}`;
    const existing = [...this.uploads.values()].find((upload) =>
      !upload.complete &&
      upload.safeFileName === safeFileName &&
      upload.fileSize === fileSize &&
      upload.fingerprint === fingerprint
    );

    if (existing) {
      existing.uploadedBytes = await this.readTempSize(existing);
      existing.updatedAt = Date.now();
      await this.persistUploadResumeState();
      res.json({ ok: true, uploadId: existing.id, chunkSize: this.chunkSize, uploadedBytes: existing.uploadedBytes });
      return;
    }

    const id = crypto.randomBytes(16).toString('hex');
    const tempPath = path.join(this.options.receiveFolder, `.hotdrop-${id}-${safeFileName}.part`);
    await fsp.writeFile(tempPath, Buffer.alloc(0), { flag: 'wx' });

    const upload: UploadSession = {
      id,
      safeFileName,
      originalFileName: body.fileName,
      fileSize,
      mimeType: body.mimeType || 'application/octet-stream',
      fingerprint,
      tempPath,
      uploadedBytes: 0,
      complete: false,
      lastFlushedBytes: 0,
      createdAt: Date.now(),
      updatedAt: Date.now()
    };

    this.uploads.set(id, upload);
    await this.persistUploadResumeState();
    this.log('info', `Upload session created for ${safeFileName}.`);
    res.json({ ok: true, uploadId: id, chunkSize: this.chunkSize, uploadedBytes: 0 });
    this.emitState();
  }

  private async handleUploadStatus(req: Request, res: Response<UploadStatusResponse | ApiErrorResponse>): Promise<void> {
    const upload = this.uploads.get(paramValue(req.params.uploadId));
    if (!upload) {
      jsonError(res, 404, 'Upload session not found.');
      return;
    }

    upload.uploadedBytes = upload.complete ? upload.fileSize : await this.readTempSize(upload);
    res.json({
      ok: true,
      uploadedBytes: upload.uploadedBytes,
      fileSize: upload.fileSize,
      complete: upload.complete,
      fileName: upload.safeFileName,
      savedFileName: upload.savedFileName
    });
  }

  private async handleUploadPatch(req: Request, res: Response): Promise<void> {
    const upload = this.uploads.get(paramValue(req.params.uploadId));
    if (!upload) {
      drainRequest(req);
      jsonError(res, 404, 'Upload session not found.');
      return;
    }
    if (this.canceledUploadIds.has(upload.id)) {
      drainRequest(req);
      jsonError(res, 410, 'Upload was canceled.');
      return;
    }
    if (upload.complete) {
      drainRequest(req);
      jsonError(res, 409, 'Upload is already complete.');
      return;
    }

    upload.uploadedBytes = await this.readTempSize(upload);
    const offsetResult = validateUploadOffset(req.headers['upload-offset'], upload.uploadedBytes);
    if (!offsetResult.ok) {
      drainRequest(req);
      jsonError(res, offsetResult.status, offsetResult.error);
      return;
    }

    const contentLength = readContentLength(req);
    if (contentLength !== null && offsetResult.offset + contentLength > upload.fileSize) {
      drainRequest(req);
      jsonError(res, 413, 'Chunk exceeds declared upload size.');
      return;
    }

    const transferKey = `upload:${upload.id}`;
    if (this.activeTransferKey && this.activeTransferKey !== transferKey) {
      drainRequest(req);
      jsonError(res, 409, 'Another transfer is already active.');
      return;
    }

    const clientIp = getClientIp(req);
    this.beginTransfer({
      key: transferKey,
      direction: 'upload',
      fileName: upload.safeFileName,
      fileSize: upload.fileSize,
      transferredBytes: upload.uploadedBytes,
      targetBytes: upload.fileSize,
      clientIp,
      socket: req.socket,
      route: 'PATCH /api/uploads/:uploadId',
      rangeInfo: `${upload.uploadedBytes}-${upload.fileSize}`,
      resumable: true
    });

    let received = 0;
    req.on('data', (chunk: string | Buffer) => {
      received += Buffer.byteLength(chunk);
      if (this.canceledUploadIds.has(upload.id)) {
        req.destroy(new Error('Upload canceled.'));
        return;
      }
      this.touch();
      this.updateTransfer(offsetResult.offset + received);
    });

    try {
      const writeStream = fs.createWriteStream(upload.tempPath, {
        flags: 'a',
        highWaterMark: STREAM_HIGH_WATER_MARK
      });
      await pipeline(req, writeStream);
      if (this.canceledUploadIds.has(upload.id)) {
        throw new Error('Upload canceled.');
      }
      upload.uploadedBytes = await this.readTempSize(upload);
      upload.updatedAt = Date.now();

      if (upload.uploadedBytes > upload.fileSize) {
        throw new Error('Upload exceeded declared file size.');
      }

      if (upload.uploadedBytes === upload.fileSize) {
        await this.flushUpload(upload, true);
        await this.completeUpload(upload);
        await this.persistUploadResumeState();
        this.finishTransfer('complete', upload.uploadedBytes);
        this.log('success', `Received ${upload.savedFileName ?? upload.safeFileName} from ${clientIp}.`);
      } else {
        await this.flushUpload(upload, false);
        await this.persistUploadResumeState();
        this.updateTransfer(upload.uploadedBytes);
      }

      res.json({ ok: true, uploadedBytes: upload.uploadedBytes });
      this.emitState();
    } catch (error) {
      upload.uploadedBytes = await this.readTempSize(upload).catch(() => offsetResult.offset + received);
      upload.updatedAt = Date.now();
      await this.persistUploadResumeState();
      const message = error instanceof Error ? error.message : 'Upload failed.';
      if (this.activeTransferKey === transferKey) {
        this.finishTransfer('canceled', upload.uploadedBytes, message);
        this.log(
          this.canceledUploadIds.has(upload.id) ? 'info' : 'warn',
          this.canceledUploadIds.has(upload.id)
            ? `Upload canceled for ${upload.safeFileName}.`
            : `Upload paused at ${upload.uploadedBytes} bytes for ${upload.safeFileName}.`
        );
      }
      if (!res.headersSent) {
        jsonError(res, 499, message);
      }
    } finally {
      this.activeTransferSockets.delete(req.socket);
    }
  }

  private async handleUploadCancel(req: Request, res: Response): Promise<void> {
    const upload = this.uploads.get(paramValue(req.params.uploadId));
    if (!upload) {
      res.json({ ok: true });
      return;
    }

    this.canceledUploadIds.add(upload.id);
    if (!upload.complete) {
      await fsp.rm(upload.tempPath, { force: true });
    }
    this.uploads.delete(upload.id);
    await this.persistUploadResumeState();
    const transferKey = `upload:${upload.id}`;
    const shouldClearTransfer = this.activeTransferKey === transferKey || this.transferMatchesUpload(upload.safeFileName);
    if (this.activeTransferKey === transferKey) {
      this.finishTransfer('canceled', upload.uploadedBytes, 'Upload canceled.');
    }
    if (shouldClearTransfer) {
      this.clearTransferSnapshot();
    }
    this.log('info', `Upload canceled for ${upload.safeFileName}.`);
    res.json({ ok: true });
  }

  private async handleCreateUploadV2(
    req: Request<unknown, unknown, UploadCreateRequest>,
    res: Response<UploadV2CreateResponse | ApiErrorResponse>
  ): Promise<void> {
    if (req.header('x-hotdrop-upload-protocol') !== '2') {
      jsonError(res, 400, 'Missing upload protocol v2 header.');
      return;
    }

    const body = req.body;
    const fileSize = Number(body.fileSize);
    if (!body.fileName || !Number.isSafeInteger(fileSize) || fileSize < 0) {
      jsonError(res, 400, 'Invalid upload metadata.');
      return;
    }

    if (fileSize > this.options.maxUploadSize) {
      jsonError(res, 413, `File too large. Maximum receive size is ${humanBytes(this.options.maxUploadSize)}.`);
      return;
    }

    await fsp.mkdir(this.options.receiveFolder, { recursive: true });

    const safeFileName = sanitizeFileName(body.fileName);
    const fingerprint = typeof body.fingerprint === 'string' && body.fingerprint.length <= 240
      ? body.fingerprint
      : `${safeFileName}:${fileSize}`;

    const existing = [...this.uploadsV2.values()].find((upload) =>
      !upload.complete &&
      upload.safeFileName === safeFileName &&
      upload.fileSize === fileSize &&
      upload.fingerprint === fingerprint &&
      upload.chunkSize === this.chunkSize
    );

    if (existing) {
      existing.updatedAt = Date.now();
      await this.persistUploadResumeState();
      res.json(toUploadV2CreateResponse(existing));
      return;
    }

    const id = crypto.randomBytes(16).toString('hex');
    const tempPath = path.join(this.options.receiveFolder, `.hotdrop-v2-${id}-${safeFileName}.part`);
    await fsp.writeFile(tempPath, Buffer.alloc(0), { flag: 'wx' });
    await fsp.truncate(tempPath, fileSize);

    const upload: UploadV2Session = {
      id,
      safeFileName,
      originalFileName: body.fileName,
      fileSize,
      mimeType: body.mimeType || 'application/octet-stream',
      fingerprint,
      tempPath,
      chunkSize: this.chunkSize,
      totalChunks: Math.max(1, Math.ceil(fileSize / this.chunkSize)),
      completedChunks: new Set<number>(),
      inFlightBytes: new Map<number, number>(),
      complete: fileSize === 0,
      finalizing: false,
      lastFlushedBytes: 0,
      createdAt: Date.now(),
      updatedAt: Date.now()
    };

    this.uploadsV2.set(id, upload);
    if (upload.complete) {
      await this.completeUploadV2(upload);
    }
    await this.persistUploadResumeState();
    this.log('info', `Upload v2 session created for ${safeFileName}.`);
    res.json(toUploadV2CreateResponse(upload));
    this.emitState();
  }

  private async handleUploadV2Status(req: Request, res: Response<UploadV2StatusResponse | ApiErrorResponse>): Promise<void> {
    const upload = this.uploadsV2.get(paramValue(req.params.uploadId));
    if (!upload) {
      jsonError(res, 404, 'Upload session not found.');
      return;
    }

    res.json(toUploadV2StatusResponse(upload));
  }

  private async handleUploadV2Chunk(req: Request, res: Response): Promise<void> {
    if (req.header('x-hotdrop-upload-protocol') !== '2') {
      drainRequest(req);
      jsonError(res, 400, 'Missing upload protocol v2 header.');
      return;
    }

    const upload = this.uploadsV2.get(paramValue(req.params.uploadId));
    if (!upload) {
      drainRequest(req);
      jsonError(res, 404, 'Upload session not found.');
      return;
    }
    if (this.canceledUploadIds.has(upload.id)) {
      drainRequest(req);
      jsonError(res, 410, 'Upload was canceled.');
      return;
    }
    if (upload.complete) {
      drainRequest(req);
      res.json(toUploadV2StatusResponse(upload));
      return;
    }

    const chunkIndex = Number.parseInt(paramValue(req.params.chunkIndex), 10);
    if (!Number.isSafeInteger(chunkIndex) || chunkIndex < 0 || chunkIndex >= upload.totalChunks) {
      drainRequest(req);
      jsonError(res, 400, 'Invalid chunk index.');
      return;
    }

    if (upload.completedChunks.has(chunkIndex)) {
      drainRequest(req);
      res.json(toUploadV2StatusResponse(upload));
      return;
    }

    if (upload.inFlightBytes.has(chunkIndex)) {
      drainRequest(req);
      jsonError(res, 409, 'Chunk is already uploading.');
      return;
    }

    const expectedLength = chunkLength(upload, chunkIndex);
    const contentLength = readContentLength(req);
    if (contentLength !== null && contentLength !== expectedLength) {
      drainRequest(req);
      jsonError(res, 400, `Chunk length mismatch. Expected ${expectedLength}.`);
      return;
    }

    const transferKey = `upload-v2:${upload.id}`;
    if (this.activeTransferKey && this.activeTransferKey !== transferKey) {
      drainRequest(req);
      jsonError(res, 409, 'Another transfer is already active.');
      return;
    }

    const clientIp = getClientIp(req);
    const initialUploadedBytes = completedBytes(upload);
    this.beginTransfer({
      key: transferKey,
      direction: 'upload',
      fileName: upload.safeFileName,
      fileSize: upload.fileSize,
      transferredBytes: initialUploadedBytes,
      targetBytes: upload.fileSize,
      clientIp,
      socket: req.socket,
      route: 'PUT /api/uploads-v2/:uploadId/chunks/:chunkIndex',
      rangeInfo: `chunk ${chunkIndex + 1}/${upload.totalChunks}`,
      resumable: true
    });

    let received = 0;
    upload.inFlightBytes.set(chunkIndex, 0);
    req.on('data', (chunk: string | Buffer) => {
      received += Buffer.byteLength(chunk);
      if (this.canceledUploadIds.has(upload.id)) {
        req.destroy(new Error('Upload canceled.'));
        return;
      }
      if (received > expectedLength) {
        req.destroy(new Error('Chunk exceeds expected length.'));
        return;
      }
      upload.inFlightBytes.set(chunkIndex, received);
      this.touch();
      this.updateTransfer(completedBytes(upload) + inFlightBytes(upload));
    });

    try {
      const writeStream = fs.createWriteStream(upload.tempPath, {
        flags: 'r+',
        start: chunkIndex * upload.chunkSize,
        highWaterMark: STREAM_HIGH_WATER_MARK
      });
      await pipeline(req, writeStream);
      if (this.canceledUploadIds.has(upload.id)) {
        throw new Error('Upload canceled.');
      }

      upload.inFlightBytes.delete(chunkIndex);
      if (received !== expectedLength) {
        throw new Error(`Chunk ${chunkIndex} incomplete.`);
      }

      upload.completedChunks.add(chunkIndex);
      upload.updatedAt = Date.now();
      await this.flushUploadV2(upload, false);
      await this.persistUploadResumeState();
      this.updateTransfer(completedBytes(upload) + inFlightBytes(upload));

      if (upload.completedChunks.size === upload.totalChunks && !upload.finalizing) {
        upload.finalizing = true;
        await this.flushUploadV2(upload, true);
        await this.completeUploadV2(upload);
        await this.persistUploadResumeState();
        this.finishTransfer('complete', upload.fileSize);
        this.log('success', `Received ${upload.savedFileName ?? upload.safeFileName} from ${clientIp}.`);
      }

      res.json(toUploadV2StatusResponse(upload));
      this.emitState();
    } catch (error) {
      upload.inFlightBytes.delete(chunkIndex);
      upload.updatedAt = Date.now();
      await this.persistUploadResumeState();
      const message = error instanceof Error ? error.message : 'Upload chunk failed.';
      if (this.activeTransferKey === transferKey) {
        this.finishTransfer('canceled', completedBytes(upload), message);
        this.log(
          this.canceledUploadIds.has(upload.id) ? 'info' : 'warn',
          this.canceledUploadIds.has(upload.id)
            ? `Upload v2 canceled for ${upload.safeFileName}.`
            : `Upload v2 paused at ${completedBytes(upload)} bytes for ${upload.safeFileName}.`
        );
      }
      if (!res.headersSent) {
        jsonError(res, 499, message);
      }
    } finally {
      this.activeTransferSockets.delete(req.socket);
    }
  }

  private async handleUploadV2Cancel(req: Request, res: Response): Promise<void> {
    const upload = this.uploadsV2.get(paramValue(req.params.uploadId));
    if (!upload) {
      res.json({ ok: true });
      return;
    }

    this.canceledUploadIds.add(upload.id);
    if (!upload.complete) {
      await fsp.rm(upload.tempPath, { force: true });
    }
    this.uploadsV2.delete(upload.id);
    await this.persistUploadResumeState();
    const transferKey = `upload-v2:${upload.id}`;
    const shouldClearTransfer = this.activeTransferKey === transferKey || this.transferMatchesUpload(upload.safeFileName);
    if (this.activeTransferKey === transferKey) {
      this.finishTransfer('canceled', completedBytes(upload), 'Upload canceled.');
    }
    if (shouldClearTransfer) {
      this.clearTransferSnapshot();
    }
    this.log('info', `Upload v2 canceled for ${upload.safeFileName}.`);
    res.json({ ok: true });
  }

  private handleStop(req: Request, res: Response): void {
    const clientIp = getClientIp(req);
    if (!isLoopbackIp(clientIp)) {
      jsonError(res, 403, 'Remote stop is disabled. Stop HotDrop from the Mac app.');
      return;
    }

    res.json({ ok: true });
    setImmediate(() => {
      void this.stop('Server stopped from local API.');
    });
  }

  private validateOutgoingFile(fileId: string, res: Response): SelectedFile | null {
    const file = this.getOutgoingFiles().find((item) => item.id === fileId);
    if (!file) {
      jsonError(res, 404, 'Selected Mac file not found.');
      return null;
    }
    return file;
  }

  private setDownloadHeaders(res: Response, file: SelectedFile): void {
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', file.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', contentDisposition(file.name));
    res.setHeader('ETag', file.etag);
    res.setHeader('Last-Modified', new Date(file.lastModified).toUTCString());
  }

  private transferMatchesUpload(fileName: string): boolean {
    return !this.transfer.active &&
      this.transfer.direction === 'upload' &&
      this.transfer.phase !== 'idle' &&
      this.transfer.fileName === fileName;
  }

  private beginTransfer(options: BeginTransferOptions): void {
    const now = Date.now();
    const sameTransfer = this.activeTransferKey === options.key && this.transfer.phase === 'transferring';
    this.activeTransferKey = options.key;
    this.activeTransferSockets.add(options.socket);
    options.socket.once('close', () => this.activeTransferSockets.delete(options.socket));
    this.status = 'transferring';
    if (!sameTransfer) {
      this.transferStartedAt = now;
      this.transferBaseBytes = options.transferredBytes;
      this.speedSamples = [{ time: now, bytes: options.transferredBytes }];
    }
    this.transferTargetBytes = options.targetBytes;
    this.lastProgressEmit = 0;
    this.transfer = {
      active: true,
      direction: options.direction,
      phase: 'transferring',
      fileName: options.fileName,
      fileSize: options.fileSize,
      transferredBytes: sameTransfer ? Math.max(this.transfer.transferredBytes, options.transferredBytes) : options.transferredBytes,
      percentage: percentage(
        sameTransfer ? Math.max(this.transfer.transferredBytes, options.transferredBytes) : options.transferredBytes,
        options.fileSize
      ),
      speedBytesPerSecond: sameTransfer ? this.transfer.speedBytesPerSecond : 0,
      etaSeconds: sameTransfer ? this.transfer.etaSeconds : null,
      resumable: options.resumable,
      clientIp: options.clientIp,
      rangeInfo: options.rangeInfo,
      route: options.route,
      startedAt: this.transferStartedAt,
      updatedAt: now
    };
    this.emitState();
  }

  private updateTransfer(transferredBytes: number): void {
    const now = Date.now();
    const speed = this.recordSpeedSample(transferredBytes, now);
    const remaining = Math.max(this.transferTargetBytes - transferredBytes, 0);

    this.transfer = {
      ...this.transfer,
      active: true,
      phase: 'transferring',
      transferredBytes,
      percentage: percentage(transferredBytes, this.transfer.fileSize),
      speedBytesPerSecond: speed,
      etaSeconds: speed > 0 ? remaining / speed : null,
      updatedAt: now
    };

    if (now - this.lastProgressEmit > 250) {
      this.lastProgressEmit = now;
      this.emitState();
    }
  }

  private finishTransfer(phase: TransferPhase, transferredBytes: number, error?: string): void {
    const now = Date.now();
    const speed = this.recordSpeedSample(transferredBytes, now);
    this.transfer = {
      ...this.transfer,
      active: false,
      phase,
      transferredBytes,
      percentage: percentage(transferredBytes, this.transfer.fileSize),
      speedBytesPerSecond: speed,
      etaSeconds: phase === 'complete' ? 0 : this.transfer.etaSeconds,
      error,
      updatedAt: now
    };
    this.status = phase === 'error' ? 'error' : 'running';
    this.activeTransferKey = '';
    this.activeTransferSockets.clear();
    this.emit('transfer-finished', { ...this.transfer });
    this.emitState();
  }

  private async completeUpload(upload: UploadSession): Promise<void> {
    const destination = await uniqueDestinationPath(this.options.receiveFolder, upload.safeFileName);
    await fsp.rename(upload.tempPath, destination);
    upload.complete = true;
    upload.savedPath = destination;
    upload.savedFileName = path.basename(destination);
    upload.updatedAt = Date.now();
  }

  private async flushUpload(upload: UploadSession, force: boolean): Promise<void> {
    if (!force && upload.uploadedBytes - upload.lastFlushedBytes < FSYNC_INTERVAL_BYTES) {
      return;
    }

    await fsyncPath(upload.tempPath);
    upload.lastFlushedBytes = upload.uploadedBytes;
  }

  private async completeUploadV2(upload: UploadV2Session): Promise<void> {
    const destination = await uniqueDestinationPath(this.options.receiveFolder, upload.safeFileName);
    await fsp.rename(upload.tempPath, destination);
    upload.complete = true;
    upload.savedPath = destination;
    upload.savedFileName = path.basename(destination);
    upload.updatedAt = Date.now();
  }

  private async flushUploadV2(upload: UploadV2Session, force: boolean): Promise<void> {
    const uploadedBytes = completedBytes(upload);
    if (!force && uploadedBytes - upload.lastFlushedBytes < FSYNC_INTERVAL_BYTES) {
      return;
    }

    await fsyncPath(upload.tempPath);
    upload.lastFlushedBytes = uploadedBytes;
  }

  private async loadUploadResumeState(): Promise<void> {
    const metadataPath = this.uploadResumePath();
    let data: PersistedUploadState;

    try {
      data = JSON.parse(await fsp.readFile(metadataPath, 'utf8')) as PersistedUploadState;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.log('warn', 'Could not read upload resume metadata; starting with empty resume state.');
      }
      return;
    }

    if (data.version !== 1 || !Array.isArray(data.uploads) || !Array.isArray(data.uploadsV2)) {
      this.log('warn', 'Upload resume metadata is invalid; starting with empty resume state.');
      return;
    }

    let restored = 0;
    for (const item of data.uploads) {
      const upload = await this.restoreUploadSession(item);
      if (upload) {
        this.uploads.set(upload.id, upload);
        restored += 1;
      }
    }

    for (const item of data.uploadsV2) {
      const upload = await this.restoreUploadV2Session(item);
      if (upload) {
        this.uploadsV2.set(upload.id, upload);
        restored += 1;
      }
    }

    if (restored > 0) {
      this.log('success', `Restored ${restored} incomplete upload session${restored === 1 ? '' : 's'} for resume.`);
      await this.persistUploadResumeState();
    }
  }

  private async restoreUploadSession(item: PersistedUploadSession): Promise<UploadSession | null> {
    if (!isValidPersistedUpload(item) || !isPathInside(item.tempPath, this.options.receiveFolder)) {
      return null;
    }

    const safeFileName = sanitizeFileName(item.safeFileName);
    const tempPath = path.resolve(item.tempPath);
    let uploadedBytes = 0;
    try {
      const stat = await fsp.lstat(tempPath);
      if (!stat.isFile()) {
        return null;
      }
      uploadedBytes = Math.min(stat.size, item.fileSize);
    } catch {
      return null;
    }

    const upload: UploadSession = {
      id: item.id,
      safeFileName,
      originalFileName: item.originalFileName || safeFileName,
      fileSize: item.fileSize,
      mimeType: item.mimeType || 'application/octet-stream',
      fingerprint: item.fingerprint || `${safeFileName}:${item.fileSize}`,
      tempPath,
      uploadedBytes,
      complete: false,
      lastFlushedBytes: Math.min(item.lastFlushedBytes || 0, uploadedBytes),
      createdAt: item.createdAt || Date.now(),
      updatedAt: item.updatedAt || Date.now()
    };

    if (uploadedBytes >= upload.fileSize) {
      await this.completeUpload(upload);
      this.log('success', `Completed recovered upload ${upload.savedFileName ?? upload.safeFileName}.`);
      return null;
    }

    return upload;
  }

  private async restoreUploadV2Session(item: PersistedUploadV2Session): Promise<UploadV2Session | null> {
    if (!isValidPersistedUploadV2(item) || !isPathInside(item.tempPath, this.options.receiveFolder)) {
      return null;
    }

    const safeFileName = sanitizeFileName(item.safeFileName);
    const tempPath = path.resolve(item.tempPath);
    try {
      const stat = await fsp.lstat(tempPath);
      if (!stat.isFile()) {
        return null;
      }
    } catch {
      return null;
    }

    const completedChunks = new Set<number>(
      item.completedChunks.filter((chunkIndex) =>
        Number.isSafeInteger(chunkIndex) && chunkIndex >= 0 && chunkIndex < item.totalChunks
      )
    );

    const upload: UploadV2Session = {
      id: item.id,
      safeFileName,
      originalFileName: item.originalFileName || safeFileName,
      fileSize: item.fileSize,
      mimeType: item.mimeType || 'application/octet-stream',
      fingerprint: item.fingerprint || `${safeFileName}:${item.fileSize}`,
      tempPath,
      chunkSize: item.chunkSize,
      totalChunks: item.totalChunks,
      completedChunks,
      inFlightBytes: new Map<number, number>(),
      complete: false,
      finalizing: false,
      lastFlushedBytes: Math.min(item.lastFlushedBytes || 0, item.fileSize),
      createdAt: item.createdAt || Date.now(),
      updatedAt: item.updatedAt || Date.now()
    };

    if (completedChunks.size >= upload.totalChunks) {
      await this.completeUploadV2(upload);
      this.log('success', `Completed recovered upload ${upload.savedFileName ?? upload.safeFileName}.`);
      return null;
    }

    return upload;
  }

  private async persistUploadResumeState(): Promise<void> {
    const run = this.persistQueue.catch(() => undefined).then(() => this.writeUploadResumeState());
    this.persistQueue = run.catch((error) => {
      const message = error instanceof Error ? error.message : 'unknown error';
      this.log('warn', `Could not save upload resume metadata: ${message}`);
    });
    await this.persistQueue;
  }

  private async writeUploadResumeState(): Promise<void> {
    const uploads = [...this.uploads.values()]
      .filter((upload) => !upload.complete)
      .map((upload): PersistedUploadSession => ({
        id: upload.id,
        safeFileName: upload.safeFileName,
        originalFileName: upload.originalFileName,
        fileSize: upload.fileSize,
        mimeType: upload.mimeType,
        fingerprint: upload.fingerprint,
        tempPath: upload.tempPath,
        uploadedBytes: upload.uploadedBytes,
        lastFlushedBytes: upload.lastFlushedBytes,
        createdAt: upload.createdAt,
        updatedAt: upload.updatedAt
      }));

    const uploadsV2 = [...this.uploadsV2.values()]
      .filter((upload) => !upload.complete)
      .map((upload): PersistedUploadV2Session => ({
        id: upload.id,
        safeFileName: upload.safeFileName,
        originalFileName: upload.originalFileName,
        fileSize: upload.fileSize,
        mimeType: upload.mimeType,
        fingerprint: upload.fingerprint,
        tempPath: upload.tempPath,
        chunkSize: upload.chunkSize,
        totalChunks: upload.totalChunks,
        completedChunks: completedChunkList(upload),
        lastFlushedBytes: upload.lastFlushedBytes,
        createdAt: upload.createdAt,
        updatedAt: upload.updatedAt
      }));

    const metadataPath = this.uploadResumePath();
    if (uploads.length === 0 && uploadsV2.length === 0) {
      await fsp.rm(metadataPath, { force: true });
      return;
    }

    const payload: PersistedUploadState = { version: 1, uploads, uploadsV2 };
    const tmpPath = `${metadataPath}.${process.pid}.tmp`;
    await fsp.writeFile(tmpPath, JSON.stringify(payload, null, 2), { mode: 0o600 });
    await fsp.rename(tmpPath, metadataPath);
  }

  private uploadResumePath(): string {
    return path.join(this.options.receiveFolder, UPLOAD_RESUME_FILE);
  }

  private hasIncompleteUploads(): boolean {
    return [...this.uploads.values()].some((upload) => !upload.complete) ||
      [...this.uploadsV2.values()].some((upload) => !upload.complete);
  }

  private recordSpeedSample(transferredBytes: number, now: number): number {
    this.speedSamples.push({ time: now, bytes: transferredBytes });
    const cutoff = now - SPEED_WINDOW_MS;
    while (this.speedSamples.length > 2 && this.speedSamples[1].time < cutoff) {
      this.speedSamples.shift();
    }

    const first = this.speedSamples[0];
    const elapsedSeconds = Math.max((now - first.time) / 1000, 0.001);
    const bytes = Math.max(transferredBytes - first.bytes, 0);
    return bytes / elapsedSeconds;
  }

  private async readTempSize(upload: UploadSession): Promise<number> {
    try {
      const stat = await fsp.stat(upload.tempPath);
      return stat.size;
    } catch {
      return upload.complete ? upload.fileSize : 0;
    }
  }

  private readToken(req: Request): string {
    const header = req.header('x-hotdrop-token');
    const query = typeof req.query.token === 'string' ? req.query.token : '';
    const body = typeof req.body?.token === 'string' ? req.body.token : '';
    return header || query || body;
  }

  private readAuthToken(req: Request): string {
    const header = req.header('x-hotdrop-auth');
    const cookie = parseCookie(req.header('cookie') ?? '').hotdrop_auth ?? '';
    return header || cookie;
  }

  private touch(): void {
    this.lastActivityAt = Date.now();
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
    }
    this.idleTimer = setTimeout(() => {
      if (this.transfer.active) {
        this.touch();
        return;
      }
      if (this.hasIncompleteUploads()) {
        this.touch();
        return;
      }
      void this.stop('Server stopped after 14 days of idle time.');
    }, IDLE_TIMEOUT_MS);
  }

  private getIdleRemainingMs(): number {
    if (this.status === 'stopped') {
      return 0;
    }
    return Math.max(0, IDLE_TIMEOUT_MS - (Date.now() - this.lastActivityAt));
  }

  private log(level: LogLevel, message: string): void {
    this.emit('log', { level, message });
  }

  private emitState(): void {
    this.emit('state-changed');
  }
}

export async function buildSelectedFile(filePath: string): Promise<SelectedFile> {
  const stat = await fsp.stat(filePath);
  if (!stat.isFile()) {
    throw new Error('Select a regular file.');
  }

  const name = path.basename(filePath);
  const id = crypto.randomBytes(16).toString('hex');
  const lastModified = stat.mtimeMs;
  const etag = `"${crypto.createHash('sha256').update(`${filePath}:${stat.size}:${lastModified}`).digest('hex').slice(0, 24)}"`;

  return {
    id,
    path: filePath,
    name,
    size: stat.size,
    mimeType: mime.lookup(name) || 'application/octet-stream',
    etag,
    lastModified,
    canResume: true,
    encrypted: false
  };
}

function toPublicFile(file: SelectedFile): PublicFileMetadata {
  const { path: _path, ...publicFile } = file;
  return publicFile;
}

function createIdleTransfer(): TransferSnapshot {
  return {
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
  };
}

function jsonError(res: Response, status: number, error: string): void {
  res.status(status).json({ ok: false, error });
}

function secureEqual(a: string, b: string): boolean {
  const aHash = crypto.createHash('sha256').update(a).digest();
  const bHash = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(aHash, bHash);
}

function getClientIp(req: Request): string {
  const raw = req.ip || req.socket.remoteAddress || '';
  return raw.replace(/^::ffff:/, '').replace(/^::1$/, '127.0.0.1');
}

function isLoopbackIp(ip: string): boolean {
  return ip === '127.0.0.1' || ip === '::1' || ip === 'localhost';
}

function isStateChangingMethod(method: string): boolean {
  return !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase());
}

function isSameOriginRequest(req: Request): boolean {
  const origin = req.header('origin');
  if (!origin) {
    return true;
  }

  const host = req.header('host');
  if (!host) {
    return false;
  }

  try {
    const originUrl = new URL(origin);
    return originUrl.protocol === 'https:' && originUrl.host === host;
  } catch {
    return false;
  }
}

function isPathInside(filePath: string, parentPath: string): boolean {
  const relative = path.relative(path.resolve(parentPath), path.resolve(filePath));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function isValidPersistedUpload(item: PersistedUploadSession): boolean {
  return isValidPersistedUploadBase(item);
}

function isValidPersistedUploadBase(item: { id: string; safeFileName: string; fileSize: number; tempPath: string }): boolean {
  return Boolean(item) &&
    isSafeToken(item.id) &&
    typeof item.safeFileName === 'string' &&
    Number.isSafeInteger(item.fileSize) &&
    item.fileSize >= 0 &&
    typeof item.tempPath === 'string';
}

function isValidPersistedUploadV2(item: PersistedUploadV2Session): boolean {
  return isValidPersistedUploadBase(item) &&
    Number.isSafeInteger(item.chunkSize) &&
    item.chunkSize > 0 &&
    Number.isSafeInteger(item.totalChunks) &&
    item.totalChunks > 0 &&
    Array.isArray(item.completedChunks);
}

function isSafeToken(value: string): boolean {
  return typeof value === 'string' && /^[a-f0-9]{32}$/i.test(value);
}

function parseCookie(header: string): Record<string, string> {
  return header.split(';').reduce<Record<string, string>>((acc, item) => {
    const [rawKey, ...rawValue] = item.trim().split('=');
    if (!rawKey) {
      return acc;
    }
    acc[rawKey] = decodeURIComponent(rawValue.join('=') || '');
    return acc;
  }, {});
}

function contentDisposition(fileName: string): string {
  const fallback = sanitizeFileName(fileName).replace(/["\\]/g, '_');
  const encoded = encodeURIComponent(fileName).replace(/['()*]/g, (char) =>
    `%${char.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

function percentage(transferredBytes: number, fileSize: number): number {
  if (fileSize <= 0) {
    return 0;
  }
  return Math.min(100, (transferredBytes / fileSize) * 100);
}

function readContentLength(req: Request): number | null {
  const raw = req.header('content-length');
  if (!raw) {
    return null;
  }
  const value = Number.parseInt(raw, 10);
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function chunkLength(upload: UploadV2Session, chunkIndex: number): number {
  const start = chunkIndex * upload.chunkSize;
  return Math.max(0, Math.min(upload.chunkSize, upload.fileSize - start));
}

function completedBytes(upload: UploadV2Session): number {
  let bytes = 0;
  for (const chunkIndex of upload.completedChunks) {
    bytes += chunkLength(upload, chunkIndex);
  }
  return bytes;
}

function inFlightBytes(upload: UploadV2Session): number {
  let bytes = 0;
  for (const value of upload.inFlightBytes.values()) {
    bytes += value;
  }
  return bytes;
}

function completedChunkList(upload: UploadV2Session): number[] {
  return [...upload.completedChunks].sort((a, b) => a - b);
}

function toUploadV2CreateResponse(upload: UploadV2Session): UploadV2CreateResponse {
  return {
    ok: true,
    protocolVersion: 2,
    uploadId: upload.id,
    chunkSize: upload.chunkSize,
    totalChunks: upload.totalChunks,
    completedChunks: completedChunkList(upload),
    uploadedBytes: completedBytes(upload),
    workerLimit: MAX_UPLOAD_WORKERS
  };
}

function toUploadV2StatusResponse(upload: UploadV2Session): UploadV2StatusResponse {
  return {
    ok: true,
    protocolVersion: 2,
    uploadedBytes: completedBytes(upload),
    fileSize: upload.fileSize,
    chunkSize: upload.chunkSize,
    totalChunks: upload.totalChunks,
    completedChunks: completedChunkList(upload),
    complete: upload.complete,
    fileName: upload.safeFileName,
    savedFileName: upload.savedFileName
  };
}

function drainRequest(req: Request): void {
  req.resume();
}

function paramValue(value: string | string[] | undefined): string {
  if (Array.isArray(value)) {
    return value[0] ?? '';
  }
  return value ?? '';
}

function humanBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) {
    const gb = bytes / 1024 ** 3;
    return `${gb % 1 === 0 ? gb : gb.toFixed(1)} GB`;
  }
  if (bytes >= 1024 ** 2) {
    return `${Math.round(bytes / 1024 ** 2)} MB`;
  }
  return `${bytes} B`;
}

async function fsyncPath(filePath: string): Promise<void> {
  const handle = await fsp.open(filePath, 'r+');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}
