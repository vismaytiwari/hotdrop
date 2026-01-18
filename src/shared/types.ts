export type ServerStatus = 'stopped' | 'running' | 'transferring' | 'error';
export type TransferDirection = 'download' | 'upload';
export type TransferPhase = 'idle' | 'transferring' | 'complete' | 'error' | 'canceled' | 'paused';
export type LogLevel = 'info' | 'warn' | 'error' | 'success';

export interface LocalInterface {
  name: string;
  address: string;
  family: 'IPv4';
  internal: boolean;
  score: number;
  warning?: string;
}

export interface PublicFileMetadata {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  etag: string;
  lastModified: number;
  canResume: boolean;
  encrypted: boolean;
}

export interface OutgoingQueueItem extends PublicFileMetadata {
  queueIndex: number;
}

export interface SelectedFile extends PublicFileMetadata {
  path: string;
}

export interface TransferSnapshot {
  active: boolean;
  direction: TransferDirection | null;
  phase: TransferPhase;
  fileName: string;
  fileSize: number;
  transferredBytes: number;
  percentage: number;
  speedBytesPerSecond: number;
  etaSeconds: number | null;
  resumable: boolean;
  clientIp: string;
  rangeInfo: string;
  route: string;
  error?: string;
  startedAt: number | null;
  updatedAt: number | null;
}

export interface LogEntry {
  id: string;
  timestamp: number;
  level: LogLevel;
  message: string;
}

export interface TransferHistoryEntry {
  id: string;
  timestamp: number;
  direction: TransferDirection;
  phase: Exclude<TransferPhase, 'idle' | 'transferring'>;
  fileName: string;
  fileSize: number;
  transferredBytes: number;
  percentage: number;
  clientIp: string;
  resumable: boolean;
  note?: string;
}

export interface CacheSummary {
  pendingUploads: number;
  recoverableBytes: number;
  metadataBytes: number;
  partialFiles: number;
}

export interface StartServerOptions {
  selectedIp: string;
  port: number;
  password: string;
  receiveFolder: string;
  chunkSize?: number;
  encryptionEnabled: boolean;
  maxUploadSize: number;
}

export interface AppState {
  appName: 'HotDrop';
  status: ServerStatus;
  selectedIp: string;
  port: number;
  mode: 'Local Hotspot Mode';
  serverUrl: string;
  qrDataUrl: string;
  sessionToken: string;
  passwordEnabled: boolean;
  encryptionEnabled: boolean;
  encryptionAvailable: boolean;
  encryptionNote: string;
  idleTimeoutMs: number;
  idleRemainingMs: number;
  receiveFolder: string;
  chunkSize: number;
  maxUploadSize: number;
  outgoingFile: PublicFileMetadata | null;
  outgoingQueue: OutgoingQueueItem[];
  transfer: TransferSnapshot;
  connectedClientIp: string;
  localInterfaces: LocalInterface[];
  logs: LogEntry[];
  history: TransferHistoryEntry[];
  cacheSummary: CacheSummary;
  warning: string;
}

export interface SessionInfoResponse {
  ok: true;
  appName: 'HotDrop';
  macDeviceName: string;
  status: ServerStatus;
  selectedIp: string;
  port: number;
  encryptionEnabled: boolean;
  encryptionAvailable: boolean;
  encryptionNote: string;
  chunkSize: number;
  parallelUpload: {
    ok: true;
    modes: Array<'normal' | 'faster' | 'max'>;
    fasterWorkers: number;
    maxWorkers: number;
  };
  idleRemainingMs: number;
  connectedClientIp: string;
}

export interface LoginResponse {
  ok: true;
  authToken: string;
  expiresAt: number;
}

export interface UploadCreateRequest {
  fileName: string;
  fileSize: number;
  mimeType: string;
  fingerprint?: string;
  token?: string;
  authToken?: string;
}

export interface UploadCreateResponse {
  ok: true;
  uploadId: string;
  chunkSize: number;
  uploadedBytes: number;
}

export interface UploadStatusResponse {
  ok: true;
  uploadedBytes: number;
  fileSize: number;
  complete: boolean;
  fileName: string;
  savedFileName?: string;
}

export interface UploadV2CreateResponse {
  ok: true;
  protocolVersion: 2;
  uploadId: string;
  chunkSize: number;
  totalChunks: number;
  completedChunks: number[];
  uploadedBytes: number;
  workerLimit: number;
}

export interface UploadV2StatusResponse {
  ok: true;
  protocolVersion: 2;
  uploadedBytes: number;
  fileSize: number;
  chunkSize: number;
  totalChunks: number;
  completedChunks: number[];
  complete: boolean;
  fileName: string;
  savedFileName?: string;
}

export interface ApiErrorResponse {
  ok: false;
  error: string;
}
