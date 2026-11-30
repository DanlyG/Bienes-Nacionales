const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// Función para calcular CRC32 para los chunks de PNG
function crc32(buf) {
  let table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = ((c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1));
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
  const typeAndData = buf.subarray(4, 8 + len);
  const crc = crc32(typeAndData);
  buf.writeUInt32BE(crc, 8 + len);
  return buf;
}

function generatePng(width, height, withLightMargin = true) {
  // Encabezado PNG
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  // IHDR
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const ihdrChunk = makeChunk('IHDR', ihdr);

  // Generar píxeles RGBA
  // Cada línea comienza con byte de filtro 0
  const rowSize = 1 + width * 4;
  const rawData = Buffer.alloc(rowSize * height);

  const cx = width / 2;
  const cy = height / 2;
  // Con margen claro para PWA (ocupa ~62% del lienzo, dejando ~19% de aire limpio por lado)
  const squircleScale = withLightMargin ? 0.31 : 0.44;
  const emblemScale = withLightMargin ? 0.35 : 0.50;

  for (let y = 0; y < height; y++) {
    const rowOffset = y * rowSize;
    rawData[rowOffset] = 0; // Filter byte: None

    for (let x = 0; x < width; x++) {
      const pxOffset = rowOffset + 1 + x * 4;
      
      // Distancia a centro para esquina redondeada (squircle)
      const nx = Math.abs((x - cx) / (width * squircleScale));
      const ny = Math.abs((y - cy) / (height * squircleScale));
      const dist = Math.pow(nx, 4) + Math.pow(ny, 4);

      if (dist <= 1.0) {
        // Fondo con degradado naranja cálido institucional (#EA580C a #F97316)
        const t = (x + y) / (width + height);
        let r = Math.round(234 * (1 - t) + 249 * t);
        let g = Math.round(88 * (1 - t) + 115 * t);
        let b = Math.round(12 * (1 - t) + 22 * t);
        let a = 255;

        // Dibujar borde sutil interior
        if (dist > 0.90) {
          r = Math.round(r * 0.88);
          g = Math.round(g * 0.88);
          b = Math.round(b * 0.88);
        }

        // Silueta estilizada de Bienes / Edificio / Escudo en blanco
        const relX = (x - cx) / (width * emblemScale);
        const relY = (y - cy) / (height * emblemScale);

        // Edificio central (columnas y frontón)
        const inPediment = (relY >= -0.55 && relY <= -0.25 && Math.abs(relX) <= (0.55 - (relY + 0.55) * 0.9));
        const inArchitrave = (relY >= -0.25 && relY <= -0.15 && Math.abs(relX) <= 0.52);
        const inCol1 = (relY >= -0.15 && relY <= 0.35 && Math.abs(relX + 0.32) <= 0.08);
        const inCol2 = (relY >= -0.15 && relY <= 0.35 && Math.abs(relX) <= 0.08);
        const inCol3 = (relY >= -0.15 && relY <= 0.35 && Math.abs(relX - 0.32) <= 0.08);
        const inBase = (relY >= 0.35 && relY <= 0.48 && Math.abs(relX) <= 0.54);

        if (inPediment || inArchitrave || inCol1 || inCol2 || inCol3 || inBase) {
          r = 255;
          g = 255;
          b = 255;
        }

        // Insignia lila/morada en la esquina inferior derecha (#7C3AED)
        const badgeCx = withLightMargin ? width * 0.68 : width * 0.76;
        const badgeCy = withLightMargin ? height * 0.67 : height * 0.74;
        const badgeR = withLightMargin ? width * 0.115 : width * 0.16;
        const badgeDist = Math.hypot(x - badgeCx, y - badgeCy);
        if (badgeDist <= badgeR) {
          if (badgeDist <= badgeR * 0.81) {
            r = 124; g = 58; b = 237; // Lila institucional
            const bRelX = Math.abs(x - badgeCx);
            const bRelY = Math.abs(y - badgeCy);
            if (bRelX <= badgeR * 0.22 && bRelY <= badgeR * 0.22) {
              r = 255; g = 255; b = 255;
            }
          } else {
            r = 255; g = 255; b = 255; // borde blanco
          }
        }

        rawData[pxOffset] = r;
        rawData[pxOffset + 1] = g;
        rawData[pxOffset + 2] = b;
        rawData[pxOffset + 3] = a;
      } else if (withLightMargin) {
        // Fondo claro limpio (#FFFFFF) para que el ícono en móvil tenga margen/aire equilibrado
        rawData[pxOffset] = 255;
        rawData[pxOffset + 1] = 255;
        rawData[pxOffset + 2] = 255;
        rawData[pxOffset + 3] = 255;
      } else {
        // Transparente fuera del logo in-app
        rawData[pxOffset] = 0;
        rawData[pxOffset + 1] = 0;
        rawData[pxOffset + 2] = 0;
        rawData[pxOffset + 3] = 0;
      }
    }
  }

  const deflated = zlib.deflateSync(rawData);
  const idatChunk = makeChunk('IDAT', deflated);
  const iendChunk = makeChunk('IEND', Buffer.alloc(0));

  return Buffer.concat([signature, ihdrChunk, idatChunk, iendChunk]);
}

const dir = path.join(__dirname, '..', 'public', 'img');
const png192 = generatePng(192, 192, true);
const png512 = generatePng(512, 512, true);
const logo512 = generatePng(512, 512, false);

fs.writeFileSync(path.join(dir, 'icon-192.png'), png192);
fs.writeFileSync(path.join(dir, 'icon-512.png'), png512);
fs.writeFileSync(path.join(dir, 'logo.png'), logo512);

console.log('Iconos PNG válidos generados con margen limpio: 192x192, 512x512 y logo.png.');
