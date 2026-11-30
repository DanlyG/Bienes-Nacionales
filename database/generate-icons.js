const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// CRC32 para chunks PNG
function crc32(buf) {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) {
    crc = (crc >>> 8) ^ table[(crc ^ buf[i]) & 0xFF];
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function makeChunk(type, data) {
  const len = data.length;
  const buf = Buffer.alloc(8 + len + 4);
  buf.writeUInt32BE(len, 0);
  buf.write(type, 4, 4, 'ascii');
  data.copy(buf, 8);
  const crc = crc32(buf.subarray(4, 8 + len));
  buf.writeUInt32BE(crc, 8 + len);
  return buf;
}

/**
 * Decodifica la imagen principal (32-bit BGRA DIB) desde el archivo oficial .ico
 */
function decodeIcoRgba(icoPath) {
  const buf = fs.readFileSync(icoPath);
  const count = buf.readUInt16LE(4);
  if (count < 1) throw new Error('El archivo .ico no contiene imágenes.');

  // Tomar la entrada de mayor resolución
  let bestIdx = 0;
  let bestArea = 0;
  for (let i = 0; i < count; i++) {
    const off = 6 + i * 16;
    const w = buf[off] || 256;
    const h = buf[off + 1] || 256;
    if (w * h > bestArea) {
      bestArea = w * h;
      bestIdx = i;
    }
  }

  const entryOff = 6 + bestIdx * 16;
  const dataOff = buf.readUInt32LE(entryOff + 12);
  const dib = buf.subarray(dataOff);

  // Si es PNG embebido, no es DIB (en este proyecto es DIB 32-bit)
  const biSize = dib.readUInt32LE(0);
  const width = dib.readInt32LE(4);
  const rawHeight = dib.readInt32LE(8);
  const height = Math.abs(rawHeight) / 2;
  const bitCount = dib.readUInt16LE(14);

  if (bitCount !== 32) {
    throw new Error(`Se esperaba ICO de 32 bits, se encontró ${bitCount} bits.`);
  }

  const rgba = Buffer.alloc(width * height * 4);
  const pixelOffset = biSize;
  let hasAlpha = false;

  for (let y = 0; y < height; y++) {
    const srcY = rawHeight > 0 ? (height - 1 - y) : y;
    for (let x = 0; x < width; x++) {
      const s = pixelOffset + (srcY * width + x) * 4;
      const d = (y * width + x) * 4;
      const b = dib[s];
      const g = dib[s + 1];
      const r = dib[s + 2];
      const a = dib[s + 3];
      if (a > 0) hasAlpha = true;
      rgba[d] = r;
      rgba[d + 1] = g;
      rgba[d + 2] = b;
      rgba[d + 3] = a;
    }
  }

  // Si el canal alfa viniera en 0, usar la máscara AND
  if (!hasAlpha) {
    const andOffset = pixelOffset + width * height * 4;
    const andStride = Math.ceil(width / 32) * 4;
    for (let y = 0; y < height; y++) {
      const srcY = rawHeight > 0 ? (height - 1 - y) : y;
      for (let x = 0; x < width; x++) {
        const byteVal = dib[andOffset + srcY * andStride + (x >> 3)];
        const bit = (byteVal >> (7 - (x & 7))) & 1;
        rgba[(y * width + x) * 4 + 3] = bit ? 0 : 255;
      }
    }
  }

  // Recortar bordes transparentes para centrar perfectamente el emblema
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const a = rgba[(y * width + x) * 4 + 3];
      if (a > 8) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  return { width, height, rgba, minX, minY, maxX, maxY };
}

function sampleBilinear(src, sx, sy) {
  const { width, height, rgba } = src;
  if (sx < 0 || sy < 0 || sx >= width - 1 || sy >= height - 1) {
    const ix = Math.round(sx);
    const iy = Math.round(sy);
    if (ix < 0 || iy < 0 || ix >= width || iy >= height) return [0, 0, 0, 0];
    const idx = (iy * width + ix) * 4;
    return [rgba[idx], rgba[idx + 1], rgba[idx + 2], rgba[idx + 3]];
  }

  const x0 = Math.floor(sx);
  const y0 = Math.floor(sy);
  const fx = sx - x0;
  const fy = sy - y0;

  const i00 = (y0 * width + x0) * 4;
  const i10 = (y0 * width + x0 + 1) * 4;
  const i01 = ((y0 + 1) * width + x0) * 4;
  const i11 = ((y0 + 1) * width + x0 + 1) * 4;

  const w00 = (1 - fx) * (1 - fy);
  const w10 = fx * (1 - fy);
  const w01 = (1 - fx) * fy;
  const w11 = fx * fy;

  const a = rgba[i00 + 3] * w00 + rgba[i10 + 3] * w10 + rgba[i01 + 3] * w01 + rgba[i11 + 3] * w11;
  if (a < 0.5) return [0, 0, 0, 0];

  // Premultiplied interpolation para evitar halos oscuros en bordes suaves
  const r = (rgba[i00] * rgba[i00 + 3] * w00 + rgba[i10] * rgba[i10 + 3] * w10 + rgba[i01] * rgba[i01 + 3] * w01 + rgba[i11] * rgba[i11 + 3] * w11) / a;
  const g = (rgba[i00 + 1] * rgba[i00 + 3] * w00 + rgba[i10 + 1] * rgba[i10 + 3] * w10 + rgba[i01 + 1] * rgba[i01 + 3] * w01 + rgba[i11 + 1] * rgba[i11 + 3] * w11) / a;
  const b = (rgba[i00 + 2] * rgba[i00 + 3] * w00 + rgba[i10 + 2] * rgba[i10 + 3] * w10 + rgba[i01 + 2] * rgba[i01 + 3] * w01 + rgba[i11 + 2] * rgba[i11 + 3] * w11) / a;

  return [r, g, b, a];
}

function renderLogoPng(src, outSize, fillRatio, withWhiteBg) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(outSize, 0);
  ihdr.writeUInt32BE(outSize, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const ihdrChunk = makeChunk('IHDR', ihdr);

  const cropW = src.maxX - src.minX + 1;
  const cropH = src.maxY - src.minY + 1;
  const targetMax = outSize * fillRatio;
  const scale = targetMax / Math.max(cropW, cropH);
  const drawW = cropW * scale;
  const drawH = cropH * scale;
  const offsetX = (outSize - drawW) / 2;
  const offsetY = (outSize - drawH) / 2;

  const rowSize = 1 + outSize * 4;
  const rawData = Buffer.alloc(rowSize * outSize);

  for (let y = 0; y < outSize; y++) {
    const rowOffset = y * rowSize;
    rawData[rowOffset] = 0;

    for (let x = 0; x < outSize; x++) {
      const pxOffset = rowOffset + 1 + x * 4;
      const sx = src.minX + (x - offsetX) / scale;
      const sy = src.minY + (y - offsetY) / scale;

      let [r, g, b, a] = [0, 0, 0, 0];
      if (sx >= src.minX && sx <= src.maxX && sy >= src.minY && sy <= src.maxY) {
        [r, g, b, a] = sampleBilinear(src, sx, sy);
      }

      if (withWhiteBg) {
        const alpha = a / 255;
        rawData[pxOffset] = Math.round(r * alpha + 255 * (1 - alpha));
        rawData[pxOffset + 1] = Math.round(g * alpha + 255 * (1 - alpha));
        rawData[pxOffset + 2] = Math.round(b * alpha + 255 * (1 - alpha));
        rawData[pxOffset + 3] = 255;
      } else {
        rawData[pxOffset] = Math.round(r);
        rawData[pxOffset + 1] = Math.round(g);
        rawData[pxOffset + 2] = Math.round(b);
        rawData[pxOffset + 3] = Math.round(a);
      }
    }
  }

  const deflated = zlib.deflateSync(rawData);
  const idatChunk = makeChunk('IDAT', deflated);
  const iendChunk = makeChunk('IEND', Buffer.alloc(0));

  return Buffer.concat([signature, ihdrChunk, idatChunk, iendChunk]);
}

const imgDir = path.join(__dirname, '..', 'public', 'img');
const icoPath = path.join(imgDir, 'favicon.ico');
const src = decodeIcoRgba(icoPath);

// PWA Icons con margen claro limpio (~70% ocupado, ~15% de aire blanco por lado)
fs.writeFileSync(path.join(imgDir, 'icon-192.png'), renderLogoPng(src, 192, 0.70, true));
fs.writeFileSync(path.join(imgDir, 'icon-512.png'), renderLogoPng(src, 512, 0.70, true));
// Logo in-app transparente a partir del .ico oficial
fs.writeFileSync(path.join(imgDir, 'logo.png'), renderLogoPng(src, 512, 0.90, false));

console.log(`Iconos PWA y logo.png generados desde favicon.ico (${src.width}x${src.height}).`);
