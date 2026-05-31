const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    }
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typeBuf = Buffer.from(type);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createPng(size, drawPixel) {
  const raw = [];
  for (let y = 0; y < size; y++) {
    raw.push(0);
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = drawPixel(x, y);
      raw.push(r, g, b, a);
    }
  }
  const compressed = zlib.deflateSync(Buffer.from(raw));

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', compressed),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function pulseIcon(size) {
  return createPng(size, (x, y) => {
    const cx = size / 2;
    const cy = size / 2;
    const dx = x - cx + 0.5;
    const dy = y - cy + 0.5;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const ring = Math.abs(dist - size * 0.28) < 1.2;
    const dot = dist < size * 0.12;
    const pulse = Math.abs(dist - size * 0.42) < 0.8 && (x + y) % 3 === 0;

    if (dot || ring || pulse) {
      return [34, 211, 238, dot ? 255 : ring ? 220 : 140];
    }
    return [0, 0, 0, 0];
  });
}

function trayIcon(size) {
  return createPng(size, (x, y) => {
    const cx = size / 2;
    const cy = size / 2;
    const dx = x - cx + 0.5;
    const dy = y - cy + 0.5;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const active = dist < size * 0.35 && dist > size * 0.15;
    const core = dist < size * 0.12;

    if (core || active) {
      return [255, 255, 255, core ? 255 : 200];
    }
    return [0, 0, 0, 0];
  });
}

const assetsDir = path.join(__dirname, '..', 'assets');
fs.mkdirSync(assetsDir, { recursive: true });
fs.writeFileSync(path.join(assetsDir, 'icon.png'), pulseIcon(512));
fs.writeFileSync(path.join(assetsDir, 'trayTemplate.png'), trayIcon(18));
console.log('Generated assets/icon.png and assets/trayTemplate.png');
