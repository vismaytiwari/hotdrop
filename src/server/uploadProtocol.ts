import fs from 'node:fs/promises';
import path from 'node:path';

export type OffsetValidationResult =
  | { ok: true; offset: number }
  | { ok: false; status: number; error: string };

const RESERVED_WINDOWS_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

export function validateUploadOffset(rawOffset: string | string[] | undefined, currentUploadedBytes: number): OffsetValidationResult {
  const value = Array.isArray(rawOffset) ? rawOffset[0] : rawOffset;
  if (!value || !/^\d+$/.test(value)) {
    return { ok: false, status: 400, error: 'Missing or invalid Upload-Offset header.' };
  }

  const offset = Number.parseInt(value, 10);
  if (!Number.isSafeInteger(offset) || offset < 0) {
    return { ok: false, status: 400, error: 'Upload-Offset is out of range.' };
  }

  if (offset !== currentUploadedBytes) {
    return { ok: false, status: 409, error: `Upload offset mismatch. Expected ${currentUploadedBytes}.` };
  }

  return { ok: true, offset };
}

export function sanitizeFileName(input: string): string {
  const baseName = path.basename(input || 'upload.bin');
  const normalized = baseName
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .slice(0, 180);

  const safeName = normalized || 'upload.bin';
  const parsed = path.parse(safeName);
  if (RESERVED_WINDOWS_NAMES.test(parsed.name)) {
    return `_${safeName}`;
  }
  return safeName;
}

export async function uniqueDestinationPath(folder: string, safeFileName: string): Promise<string> {
  const parsed = path.parse(safeFileName);
  let candidate = path.join(folder, safeFileName);
  let index = 1;

  while (await exists(candidate)) {
    candidate = path.join(folder, `${parsed.name} (${index})${parsed.ext}`);
    index += 1;
  }

  return candidate;
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}
