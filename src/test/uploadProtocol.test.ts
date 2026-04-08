import { describe, expect, it } from 'vitest';
import { sanitizeFileName, validateUploadOffset } from '../server/uploadProtocol';

describe('validateUploadOffset', () => {
  it('accepts the exact current uploaded byte offset', () => {
    expect(validateUploadOffset('8388608', 8388608)).toEqual({ ok: true, offset: 8388608 });
  });

  it('rejects missing offsets', () => {
    expect(validateUploadOffset(undefined, 0)).toEqual({
      ok: false,
      status: 400,
      error: 'Missing or invalid Upload-Offset header.'
    });
  });

  it('rejects mismatched offsets', () => {
    expect(validateUploadOffset('4', 8)).toEqual({
      ok: false,
      status: 409,
      error: 'Upload offset mismatch. Expected 8.'
    });
  });

  it('rejects non-numeric offsets', () => {
    expect(validateUploadOffset('abc', 0)).toEqual({
      ok: false,
      status: 400,
      error: 'Missing or invalid Upload-Offset header.'
    });
  });
});

describe('sanitizeFileName', () => {
  it('drops path traversal and keeps only a safe basename', () => {
    expect(sanitizeFileName('../../secret.txt')).toBe('secret.txt');
  });

  it('replaces forbidden filename characters', () => {
    expect(sanitizeFileName('bad:name?.mp4')).toBe('bad_name_.mp4');
  });

  it('guards reserved Windows names', () => {
    expect(sanitizeFileName('con.txt')).toBe('_con.txt');
  });

  it('falls back when the name is empty', () => {
    expect(sanitizeFileName('')).toBe('upload.bin');
  });
});
