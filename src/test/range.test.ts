import { describe, expect, it } from 'vitest';
import { parseRangeHeader } from '../server/range';

describe('parseRangeHeader', () => {
  it('returns none when no Range header is present', () => {
    expect(parseRangeHeader(undefined, 100)).toEqual({ kind: 'none' });
  });

  it('parses a bounded byte range', () => {
    expect(parseRangeHeader('bytes=10-19', 100)).toEqual({
      kind: 'valid',
      range: { start: 10, end: 19 }
    });
  });

  it('parses an open-ended byte range', () => {
    expect(parseRangeHeader('bytes=90-', 100)).toEqual({
      kind: 'valid',
      range: { start: 90, end: 99 }
    });
  });

  it('parses a suffix byte range', () => {
    expect(parseRangeHeader('bytes=-20', 100)).toEqual({
      kind: 'valid',
      range: { start: 80, end: 99 }
    });
  });

  it('clamps an oversized suffix byte range to the whole file', () => {
    expect(parseRangeHeader('bytes=-200', 100)).toEqual({
      kind: 'valid',
      range: { start: 0, end: 99 }
    });
  });

  it('rejects multiple ranges for v1', () => {
    expect(parseRangeHeader('bytes=0-1,4-5', 100)).toEqual({ kind: 'unsatisfiable' });
  });

  it('rejects a range starting past EOF', () => {
    expect(parseRangeHeader('bytes=100-120', 100)).toEqual({ kind: 'unsatisfiable' });
  });

  it('rejects ranges for empty files', () => {
    expect(parseRangeHeader('bytes=0-0', 0)).toEqual({ kind: 'unsatisfiable' });
  });
});
