export interface ByteRange {
  start: number;
  end: number;
}

export type RangeParseResult =
  | { kind: 'none' }
  | { kind: 'valid'; range: ByteRange }
  | { kind: 'unsatisfiable' };

const BYTE_RANGE_PATTERN = /^bytes=(\d*)-(\d*)$/;

export function parseRangeHeader(rangeHeader: string | undefined, fileSize: number): RangeParseResult {
  if (!rangeHeader) {
    return { kind: 'none' };
  }

  if (!Number.isSafeInteger(fileSize) || fileSize < 0) {
    return { kind: 'unsatisfiable' };
  }

  const trimmed = rangeHeader.trim();
  if (trimmed.includes(',')) {
    return { kind: 'unsatisfiable' };
  }

  const match = BYTE_RANGE_PATTERN.exec(trimmed);
  if (!match) {
    return { kind: 'unsatisfiable' };
  }

  const [, startText, endText] = match;
  if (startText === '' && endText === '') {
    return { kind: 'unsatisfiable' };
  }

  if (fileSize === 0) {
    return { kind: 'unsatisfiable' };
  }

  if (startText === '') {
    const suffixLength = Number.parseInt(endText, 10);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) {
      return { kind: 'unsatisfiable' };
    }
    const start = Math.max(fileSize - suffixLength, 0);
    return { kind: 'valid', range: { start, end: fileSize - 1 } };
  }

  const start = Number.parseInt(startText, 10);
  const end = endText === '' ? fileSize - 1 : Number.parseInt(endText, 10);

  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    end < start ||
    start >= fileSize
  ) {
    return { kind: 'unsatisfiable' };
  }

  return { kind: 'valid', range: { start, end: Math.min(end, fileSize - 1) } };
}
