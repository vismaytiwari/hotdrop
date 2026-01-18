import os from 'node:os';
import type { LocalInterface } from '../shared/types';

const EXCLUDED_INTERFACE_PATTERN = /(docker|vbox|vmnet|utun|bridge|awdl|llw|lo\d*|tailscale|zt|wg)/i;

export function enumerateLocalIPv4Interfaces(): LocalInterface[] {
  const interfaces = os.networkInterfaces();
  const candidates: LocalInterface[] = [];

  for (const [name, entries] of Object.entries(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.family !== 'IPv4') {
        continue;
      }

      const isExcluded = entry.internal || EXCLUDED_INTERFACE_PATTERN.test(name);
      const privateAddress = isPrivateIPv4(entry.address);
      const hotspotLikely = /^192\.168\./.test(entry.address) || /^172\.(1[6-9]|2\d|3[0-1])\./.test(entry.address);
      const score = (privateAddress ? 50 : 0) + (hotspotLikely ? 25 : 0) - (isExcluded ? 100 : 0);

      candidates.push({
        name,
        address: entry.address,
        family: 'IPv4',
        internal: entry.internal,
        score,
        warning: privateAddress ? undefined : 'This IP does not look private. Prefer a hotspot/private LAN address.'
      });
    }
  }

  return candidates.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}

export function pickDefaultIp(interfaces: LocalInterface[]): string {
  return interfaces.find((item) => !item.internal && item.score > 0)?.address ?? interfaces[0]?.address ?? '127.0.0.1';
}

export function isPrivateIPv4(address: string): boolean {
  return (
    /^10\./.test(address) ||
    /^192\.168\./.test(address) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(address) ||
    /^169\.254\./.test(address) ||
    address === '127.0.0.1'
  );
}
