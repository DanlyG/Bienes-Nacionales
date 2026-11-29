const fs = require('fs');
const buf = fs.readFileSync('C:/Users/Admin/Downloads/INVENTARIO JULIO- DICIEMBRE 2026.xls');

// Let's search for image headers: DIB/BMP (BM), WMF (D7 CD C6 9A), EMF (01 00 00 00), PNG, JPEG
for (let i = 0; i < buf.length - 16; i++) {
  // WMF Placeable
  if (buf[i] === 0xD7 && buf[i+1] === 0xCD && buf[i+2] === 0xC6 && buf[i+3] === 0x9A) {
    console.log('Found WMF at', i);
  }
  // EMF
  if (buf[i] === 0x01 && buf[i+1] === 0x00 && buf[i+2] === 0x00 && buf[i+3] === 0x00 &&
      buf[i+40] === 0x20 && buf[i+41] === 0x45 && buf[i+42] === 0x4D && buf[i+43] === 0x46) {
    console.log('Found EMF at', i);
  }
}
