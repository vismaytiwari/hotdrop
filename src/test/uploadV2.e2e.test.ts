// Allow self-signed TLS certificates in integration tests
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { HotDropServer } from '../server/transferServer';

const PASSWORD = 'test-password';
const CHUNK_SIZE = 1024 * 1024;

describe('upload protocol v2 E2E', () => {
  let server: HotDropServer | null = null;
  let receiveFolder = '';

  afterEach(async () => {
    if (server) {
      await server.stop('test cleanup');
      server = null;
    }
    if (receiveFolder) {
      await fs.rm(receiveFolder, { recursive: true, force: true });
      receiveFolder = '';
    }
  });

  it('uploads chunks out of order, reports completed chunk indices, resumes, and writes the correct final file', async () => {
    receiveFolder = await fs.mkdtemp(path.join(os.tmpdir(), 'hotdrop-v2-'));
    server = new HotDropServer(
      {
        selectedIp: '127.0.0.1',
        port: 0,
        password: PASSWORD,
        receiveFolder,
        chunkSize: CHUNK_SIZE,
        encryptionEnabled: false,
        maxUploadSize: 32 * 1024 * 1024
      },
      () => []
    );

    await server.start();
    const baseUrl = new URL(server.getRuntimeState().serverUrl);
    baseUrl.hostname = '127.0.0.1';
    baseUrl.search = '';

    const fileBuffer = crypto.randomBytes(CHUNK_SIZE * 2 + 321);
    const authToken = await login(baseUrl, server.sessionToken);
    const headers = authHeaders(server.sessionToken, authToken);

    const created = await jsonFetch(`${baseUrl}api/uploads-v2`, {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
        'x-hotdrop-upload-protocol': '2'
      },
      body: JSON.stringify({
        fileName: '../parallel.bin',
        fileSize: fileBuffer.length,
        mimeType: 'application/octet-stream',
        fingerprint: 'parallel-e2e'
      })
    });

    expect(created.ok).toBe(true);
    expect(created.protocolVersion).toBe(2);
    expect(created.chunkSize).toBe(CHUNK_SIZE);
    expect(created.totalChunks).toBe(3);
    expect(created.completedChunks).toEqual([]);

    await putChunk(baseUrl, headers, created.uploadId, 1, fileBuffer.subarray(CHUNK_SIZE, CHUNK_SIZE * 2));

    const partialStatus = await jsonFetch(`${baseUrl}api/uploads-v2/${created.uploadId}/status?token=${server.sessionToken}`, {
      headers
    });
    expect(partialStatus.complete).toBe(false);
    expect(partialStatus.completedChunks).toEqual([1]);
    expect(partialStatus.uploadedBytes).toBe(CHUNK_SIZE);

    const recovered = await jsonFetch(`${baseUrl}api/uploads-v2`, {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
        'x-hotdrop-upload-protocol': '2'
      },
      body: JSON.stringify({
        fileName: 'parallel.bin',
        fileSize: fileBuffer.length,
        mimeType: 'application/octet-stream',
        fingerprint: 'parallel-e2e'
      })
    });
    expect(recovered.uploadId).toBe(created.uploadId);
    expect(recovered.completedChunks).toEqual([1]);

    await Promise.all([
      putChunk(baseUrl, headers, created.uploadId, 2, fileBuffer.subarray(CHUNK_SIZE * 2)),
      putChunk(baseUrl, headers, created.uploadId, 0, fileBuffer.subarray(0, CHUNK_SIZE))
    ]);

    const finalStatus = await jsonFetch(`${baseUrl}api/uploads-v2/${created.uploadId}/status?token=${server.sessionToken}`, {
      headers
    });
    expect(finalStatus.complete).toBe(true);
    expect(finalStatus.completedChunks).toEqual([0, 1, 2]);
    expect(finalStatus.uploadedBytes).toBe(fileBuffer.length);
    expect(finalStatus.savedFileName).toBe('parallel.bin');

    const saved = await fs.readFile(path.join(receiveFolder, 'parallel.bin'));
    expect(Buffer.compare(saved, fileBuffer)).toBe(0);
  });

  it('recovers an incomplete v2 upload after the Mac server restarts', async () => {
    receiveFolder = await fs.mkdtemp(path.join(os.tmpdir(), 'hotdrop-v2-restart-'));
    server = await startServer(receiveFolder);

    let baseUrl = localBaseUrl(server);
    const fileBuffer = crypto.randomBytes(CHUNK_SIZE * 2 + 777);
    let authToken = await login(baseUrl, server.sessionToken);
    let headers = authHeaders(server.sessionToken, authToken);

    const created = await jsonFetch(`${baseUrl}api/uploads-v2`, {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
        'x-hotdrop-upload-protocol': '2'
      },
      body: JSON.stringify({
        fileName: 'restart.bin',
        fileSize: fileBuffer.length,
        mimeType: 'application/octet-stream',
        fingerprint: 'restart-e2e'
      })
    });

    await putChunk(baseUrl, headers, created.uploadId, 0, fileBuffer.subarray(0, CHUNK_SIZE));
    await server.stop('restart test');

    server = await startServer(receiveFolder);
    baseUrl = localBaseUrl(server);
    authToken = await login(baseUrl, server.sessionToken);
    headers = authHeaders(server.sessionToken, authToken);

    const recovered = await jsonFetch(`${baseUrl}api/uploads-v2`, {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
        'x-hotdrop-upload-protocol': '2'
      },
      body: JSON.stringify({
        fileName: 'restart.bin',
        fileSize: fileBuffer.length,
        mimeType: 'application/octet-stream',
        fingerprint: 'restart-e2e'
      })
    });

    expect(recovered.uploadId).toBe(created.uploadId);
    expect(recovered.completedChunks).toEqual([0]);

    await Promise.all([
      putChunk(baseUrl, headers, recovered.uploadId, 1, fileBuffer.subarray(CHUNK_SIZE, CHUNK_SIZE * 2)),
      putChunk(baseUrl, headers, recovered.uploadId, 2, fileBuffer.subarray(CHUNK_SIZE * 2))
    ]);

    const finalStatus = await jsonFetch(`${baseUrl}api/uploads-v2/${recovered.uploadId}/status?token=${server.sessionToken}`, {
      headers
    });
    expect(finalStatus.complete).toBe(true);
    expect(finalStatus.uploadedBytes).toBe(fileBuffer.length);

    const saved = await fs.readFile(path.join(receiveFolder, 'restart.bin'));
    expect(Buffer.compare(saved, fileBuffer)).toBe(0);
  });

  it('cancels an incomplete v2 upload and removes the resumable session', async () => {
    receiveFolder = await fs.mkdtemp(path.join(os.tmpdir(), 'hotdrop-v2-cancel-'));
    server = await startServer(receiveFolder);

    const baseUrl = localBaseUrl(server);
    const fileBuffer = crypto.randomBytes(CHUNK_SIZE * 2);
    const authToken = await login(baseUrl, server.sessionToken);
    const headers = authHeaders(server.sessionToken, authToken);

    const created = await jsonFetch(`${baseUrl}api/uploads-v2`, {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
        'x-hotdrop-upload-protocol': '2'
      },
      body: JSON.stringify({
        fileName: 'cancel.bin',
        fileSize: fileBuffer.length,
        mimeType: 'application/octet-stream',
        fingerprint: 'cancel-e2e'
      })
    });

    await putChunk(baseUrl, headers, created.uploadId, 0, fileBuffer.subarray(0, CHUNK_SIZE));
    const cancelResponse = await jsonFetch(`${baseUrl}api/uploads-v2/${created.uploadId}/cancel?token=${server.sessionToken}`, {
      method: 'POST',
      headers
    });
    expect(cancelResponse.ok).toBe(true);

    const statusResponse = await fetch(`${baseUrl}api/uploads-v2/${created.uploadId}/status?token=${server.sessionToken}`, {
      headers
    });
    expect(statusResponse.status).toBe(404);

    await expect(fs.readdir(receiveFolder)).resolves.not.toContain(`.hotdrop-v2-${created.uploadId}-cancel.bin.part`);
  });

  it('pauses an active v2 upload without deleting the resumable session', async () => {
    receiveFolder = await fs.mkdtemp(path.join(os.tmpdir(), 'hotdrop-v2-pause-'));
    server = await startServer(receiveFolder);

    const baseUrl = localBaseUrl(server);
    const fileBuffer = crypto.randomBytes(CHUNK_SIZE * 2);
    const authToken = await login(baseUrl, server.sessionToken);
    const headers = authHeaders(server.sessionToken, authToken);

    const created = await jsonFetch(`${baseUrl}api/uploads-v2`, {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
        'x-hotdrop-upload-protocol': '2'
      },
      body: JSON.stringify({
        fileName: 'pause.bin',
        fileSize: fileBuffer.length,
        mimeType: 'application/octet-stream',
        fingerprint: 'pause-e2e'
      })
    });

    await putChunk(baseUrl, headers, created.uploadId, 0, fileBuffer.subarray(0, CHUNK_SIZE));
    expect(await server.pauseActiveTransfer('test pause')).toBe(true);
    expect(server.getRuntimeState().transfer.phase).toBe('paused');

    const status = await jsonFetch(`${baseUrl}api/uploads-v2/${created.uploadId}/status?token=${server.sessionToken}`, {
      headers
    });
    expect(status.complete).toBe(false);
    expect(status.completedChunks).toEqual([0]);

    await putChunk(baseUrl, headers, created.uploadId, 1, fileBuffer.subarray(CHUNK_SIZE));
    const finalStatus = await jsonFetch(`${baseUrl}api/uploads-v2/${created.uploadId}/status?token=${server.sessionToken}`, {
      headers
    });
    expect(finalStatus.complete).toBe(true);
  });

  it('clears a paused upload snapshot when Android cancels the upload session', async () => {
    receiveFolder = await fs.mkdtemp(path.join(os.tmpdir(), 'hotdrop-v2-pause-cancel-'));
    server = await startServer(receiveFolder);

    const baseUrl = localBaseUrl(server);
    const fileBuffer = crypto.randomBytes(CHUNK_SIZE * 2);
    const authToken = await login(baseUrl, server.sessionToken);
    const headers = authHeaders(server.sessionToken, authToken);

    const created = await jsonFetch(`${baseUrl}api/uploads-v2`, {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
        'x-hotdrop-upload-protocol': '2'
      },
      body: JSON.stringify({
        fileName: 'pause-cancel.bin',
        fileSize: fileBuffer.length,
        mimeType: 'application/octet-stream',
        fingerprint: 'pause-cancel-e2e'
      })
    });

    await putChunk(baseUrl, headers, created.uploadId, 0, fileBuffer.subarray(0, CHUNK_SIZE));
    expect(await server.pauseActiveTransfer('test pause')).toBe(true);

    const cancelResponse = await jsonFetch(`${baseUrl}api/uploads-v2/${created.uploadId}/cancel?token=${server.sessionToken}`, {
      method: 'POST',
      headers
    });
    expect(cancelResponse.ok).toBe(true);
    expect(server.getRuntimeState().transfer.phase).toBe('idle');
  });
});

async function startServer(receiveFolder: string): Promise<HotDropServer> {
  const hotdropServer = new HotDropServer(
    {
      selectedIp: '127.0.0.1',
      port: 0,
      password: PASSWORD,
      receiveFolder,
      chunkSize: CHUNK_SIZE,
      encryptionEnabled: false,
      maxUploadSize: 32 * 1024 * 1024
    },
    () => []
  );
  await hotdropServer.start();
  return hotdropServer;
}

function localBaseUrl(server: HotDropServer): URL {
  const baseUrl = new URL(server.getRuntimeState().serverUrl);
  baseUrl.hostname = '127.0.0.1';
  baseUrl.search = '';
  return baseUrl;
}

async function login(baseUrl: URL, token: string): Promise<string> {
  const response = await jsonFetch(`${baseUrl}api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, password: PASSWORD })
  });
  expect(response.ok).toBe(true);
  return response.authToken;
}

function authHeaders(token: string, authToken: string): Record<string, string> {
  return {
    'x-hotdrop-token': token,
    'x-hotdrop-auth': authToken
  };
}

async function putChunk(
  baseUrl: URL,
  headers: Record<string, string>,
  uploadId: string,
  chunkIndex: number,
  chunk: Buffer
): Promise<void> {
  const response = await fetch(`${baseUrl}api/uploads-v2/${uploadId}/chunks/${chunkIndex}?token=${headers['x-hotdrop-token']}`, {
    method: 'PUT',
    headers: {
      ...headers,
      'Content-Type': 'application/octet-stream',
      'x-hotdrop-upload-protocol': '2'
    },
    body: new Blob([new Uint8Array(chunk)])
  });
  const data = await response.json();
  expect(response.status).toBeLessThan(300);
  expect(data.ok).toBe(true);
}

async function jsonFetch(url: string, init?: RequestInit): Promise<any> {
  const response = await fetch(url, init);
  const data = await response.json();
  expect(response.status).toBeLessThan(300);
  return data;
}
