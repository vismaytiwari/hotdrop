const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const buildDir = path.join(root, 'build');
const iconsetDir = path.join(buildDir, 'icon.iconset');
const sourcePng = path.join(buildDir, 'icon.png');
const targetIcns = path.join(buildDir, 'icon.icns');
const size = 1024;
const crcTable = Array.from({ length: 256 }, (_, index) => {
  let c = index;
  for (let k = 0; k < 8; k += 1) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return c >>> 0;
});

fs.mkdirSync(buildDir, { recursive: true });
fs.rmSync(iconsetDir, { recursive: true, force: true });
fs.mkdirSync(iconsetDir, { recursive: true });

const pixels = Buffer.alloc(size * size * 4);

drawIcon();
fs.writeFileSync(sourcePng, encodePng(size, size, pixels));

const iconSizes = [
  ['icon_16x16.png', 16],
  ['icon_16x16@2x.png', 32],
  ['icon_32x32.png', 32],
  ['icon_32x32@2x.png', 64],
  ['icon_128x128.png', 128],
  ['icon_128x128@2x.png', 256],
  ['icon_256x256.png', 256],
  ['icon_256x256@2x.png', 512],
  ['icon_512x512.png', 512],
  ['icon_512x512@2x.png', 1024]
];

for (const [name, iconSize] of iconSizes) {
  execFileSync('sips', ['-z', String(iconSize), String(iconSize), sourcePng, '--out', path.join(iconsetDir, name)], {
    stdio: 'ignore'
  });
}

execFileSync('iconutil', ['-c', 'icns', iconsetDir, '-o', targetIcns], { stdio: 'inherit' });
console.log(`Generated ${path.relative(root, sourcePng)} and ${path.relative(root, targetIcns)}`);

function drawIcon() {
  fillRoundedRect(64, 64, 896, 896, 224, (x, y) => {
    const nx = (x - 64) / 896;
    const ny = (y - 64) / 896;
    const base = mix([5, 9, 20, 255], [5, 31, 44, 255], nx * 0.35 + ny * 0.65);
    const topGlow = Math.max(0, 1 - Math.hypot(nx - 0.74, ny - 0.18) / 0.7);
    const lowGlow = Math.max(0, 1 - Math.hypot(nx - 0.24, ny - 0.9) / 0.72);
    return mix(mix(base, [33, 225, 168, 255], topGlow * 0.26), [34, 157, 244, 255], lowGlow * 0.16);
  });

  fillRoundedRect(110, 110, 804, 804, 194, () => [255, 255, 255, 10]);
  strokeRoundedRect(76, 76, 872, 872, 214, [255, 255, 255, 46], 8);
  strokeRoundedRect(114, 114, 796, 796, 190, [45, 232, 143, 28], 4);

  strokeCircle(512, 536, 318, [45, 232, 143, 44], 18);
  strokeCircle(512, 536, 244, [34, 211, 238, 52], 15);
  strokeCircle(512, 536, 174, [255, 255, 255, 30], 10);

  const accent = [45, 232, 143, 255];
  const cyan = [34, 211, 238, 255];
  const ink = [5, 15, 29, 225];

  fillTriangle([524, 212], [276, 602], [772, 602], () => [0, 0, 0, 42]);
  fillCircle(538, 638, 232, () => [0, 0, 0, 54]);

  fillTriangle([512, 190], [274, 594], [750, 594], (x, y) => {
    const dx = Math.max(0, Math.min(1, (x - 274) / 476));
    const dy = Math.max(0, Math.min(1, (y - 190) / 404));
    return mix(cyan, accent, dx * 0.35 + dy * 0.65);
  });
  fillCircle(512, 630, 230, (x, y) => {
    const dx = Math.max(0, Math.min(1, (x - 282) / 460));
    const dy = Math.max(0, Math.min(1, (y - 400) / 460));
    return mix(cyan, accent, dx * 0.25 + dy * 0.75);
  });

  fillCircle(418, 432, 60, () => [255, 255, 255, 58]);
  fillRoundedRect(386, 424, 42, 164, 21, () => [255, 255, 255, 50]);
  drawBidirectionalArrow(512, 358, 726, 62, 196, 126, ink);
}

function fillRoundedRect(x, y, width, height, radius, color) {
  for (let py = Math.floor(y); py < y + height; py += 1) {
    for (let px = Math.floor(x); px < x + width; px += 1) {
      if (insideRoundedRect(px + 0.5, py + 0.5, x, y, width, height, radius)) {
        blend(px, py, typeof color === 'function' ? color(px, py) : color);
      }
    }
  }
}

function strokeRoundedRect(x, y, width, height, radius, color, strokeWidth) {
  for (let py = Math.floor(y); py < y + height; py += 1) {
    for (let px = Math.floor(x); px < x + width; px += 1) {
      const outer = insideRoundedRect(px + 0.5, py + 0.5, x, y, width, height, radius);
      const inner = insideRoundedRect(
        px + 0.5,
        py + 0.5,
        x + strokeWidth,
        y + strokeWidth,
        width - strokeWidth * 2,
        height - strokeWidth * 2,
        radius - strokeWidth
      );
      if (outer && !inner) {
        blend(px, py, color);
      }
    }
  }
}

function clearRoundedRect(x, y, width, height, radius) {
  for (let py = Math.floor(y); py < y + height; py += 1) {
    for (let px = Math.floor(x); px < x + width; px += 1) {
      if (insideRoundedRect(px + 0.5, py + 0.5, x, y, width, height, radius)) {
        const index = (py * size + px) * 4;
        pixels[index + 3] = 0;
      }
    }
  }
}

function shadowRoundedRect(x, y, width, height, radius) {
  fillRoundedRect(x + 12, y + 18, width, height, radius, () => [0, 0, 0, 55]);
}

function shadowCircle(cx, cy, radius) {
  fillCircle(cx + 14, cy + 18, radius, () => [0, 0, 0, 50]);
}

function strokeCircle(cx, cy, radius, color, strokeWidth) {
  const innerRadius = radius - strokeWidth;
  for (let py = Math.floor(cy - radius); py <= cy + radius; py += 1) {
    for (let px = Math.floor(cx - radius); px <= cx + radius; px += 1) {
      if (px < 0 || px >= size || py < 0 || py >= size) continue;
      const distance = Math.hypot(px + 0.5 - cx, py + 0.5 - cy);
      if (distance <= radius && distance >= innerRadius) {
        blend(px, py, color);
      }
    }
  }
}

function insideRoundedRect(px, py, x, y, width, height, radius) {
  const cx = Math.max(x + radius, Math.min(px, x + width - radius));
  const cy = Math.max(y + radius, Math.min(py, y + height - radius));
  return (px - cx) ** 2 + (py - cy) ** 2 <= radius ** 2;
}

function fillCircle(cx, cy, radius, color) {
  for (let py = Math.floor(cy - radius); py <= cy + radius; py += 1) {
    for (let px = Math.floor(cx - radius); px <= cx + radius; px += 1) {
      if (px < 0 || px >= size || py < 0 || py >= size) continue;
      const distance = Math.hypot(px + 0.5 - cx, py + 0.5 - cy);
      if (distance <= radius) {
        const rgba = typeof color === 'function' ? color(px, py) : color;
        blend(px, py, rgba);
      }
    }
  }
}

function fillTriangle(a, b, c, color) {
  const minX = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
  const maxX = Math.min(size - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
  const minY = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
  const maxY = Math.min(size - 1, Math.ceil(Math.max(a[1], b[1], c[1])));

  for (let py = minY; py <= maxY; py += 1) {
    for (let px = minX; px <= maxX; px += 1) {
      if (insideTriangle(px + 0.5, py + 0.5, a, b, c)) {
        blend(px, py, typeof color === 'function' ? color(px, py) : color);
      }
    }
  }
}

function drawUpArrow(cx, topY, bottomY, shaftWidth, headWidth, headHeight, color) {
  fillRoundedRect(cx - shaftWidth / 2, topY + headHeight - 8, shaftWidth, bottomY - topY - headHeight + 8, shaftWidth / 2, color);
  fillTriangle([cx, topY], [cx - headWidth / 2, topY + headHeight], [cx + headWidth / 2, topY + headHeight], () => color);
}

function drawDownArrow(cx, topY, bottomY, shaftWidth, headWidth, headHeight, color) {
  fillRoundedRect(cx - shaftWidth / 2, topY, shaftWidth, bottomY - topY - headHeight + 8, shaftWidth / 2, color);
  fillTriangle([cx, bottomY], [cx - headWidth / 2, bottomY - headHeight], [cx + headWidth / 2, bottomY - headHeight], () => color);
}

function drawBidirectionalArrow(cx, topY, bottomY, shaftWidth, headWidth, headHeight, color) {
  fillRoundedRect(cx - shaftWidth / 2, topY + headHeight - 12, shaftWidth, bottomY - topY - headHeight * 2 + 24, shaftWidth / 2, color);
  fillTriangle([cx, topY], [cx - headWidth / 2, topY + headHeight], [cx + headWidth / 2, topY + headHeight], () => color);
  fillTriangle([cx, bottomY], [cx - headWidth / 2, bottomY - headHeight], [cx + headWidth / 2, bottomY - headHeight], () => color);
}

function insideTriangle(px, py, a, b, c) {
  const d1 = sign(px, py, a, b);
  const d2 = sign(px, py, b, c);
  const d3 = sign(px, py, c, a);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

function sign(px, py, a, b) {
  return (px - b[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (py - b[1]);
}

function blend(x, y, rgba) {
  if (x < 0 || x >= size || y < 0 || y >= size) return;
  const index = (y * size + x) * 4;
  const srcA = rgba[3] / 255;
  const dstA = pixels[index + 3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  for (let channel = 0; channel < 3; channel += 1) {
    const src = rgba[channel] / 255;
    const dst = pixels[index + channel] / 255;
    pixels[index + channel] = Math.round(((src * srcA) + (dst * dstA * (1 - srcA))) / outA * 255);
  }
  pixels[index + 3] = Math.round(outA * 255);
}

function mix(a, b, amount) {
  const t = Math.max(0, Math.min(1, amount));
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
    Math.round(a[3] + (b[3] - a[3]) * t)
  ];
}

function encodePng(width, height, rgba) {
  const scanlines = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (width * 4 + 1);
    scanlines[rowStart] = 0;
    rgba.copy(scanlines, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', Buffer.concat([
      uint32(width),
      uint32(height),
      Buffer.from([8, 6, 0, 0, 0])
    ])),
    pngChunk('IDAT', zlib.deflateSync(scanlines, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function pngChunk(type, data) {
  const typeBuffer = Buffer.from(type, 'ascii');
  const crcInput = Buffer.concat([typeBuffer, data]);
  return Buffer.concat([
    uint32(data.length),
    typeBuffer,
    data,
    uint32(crc32(crcInput))
  ]);
}

function uint32(value) {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32BE(value >>> 0, 0);
  return buffer;
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
