const fs = require('fs');
const xlsx = require('xlsx');

// Let's check if there are embedded drawings/images in the file or if we can extract them
const buf = fs.readFileSync('C:/Users/Admin/Downloads/INVENTARIO JULIO- DICIEMBRE 2026.xls');
console.log('File size:', buf.length);

// Let's search for PNG or JPEG signatures in the binary buffer
let pngCount = 0;
let jpgCount = 0;
for (let i = 0; i < buf.length - 8; i++) {
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  if (buf[i] === 0x89 && buf[i+1] === 0x50 && buf[i+2] === 0x4E && buf[i+3] === 0x47 &&
      buf[i+4] === 0x0D && buf[i+5] === 0x0A && buf[i+6] === 0x1A && buf[i+7] === 0x0A) {
    pngCount++;
    console.log(`Found PNG at offset ${i}`);
    // Find IEND chunk: 49 45 4E 44 AE 42 60 82
    let end = -1;
    for (let j = i + 8; j < buf.length - 8; j++) {
      if (buf[j] === 0x49 && buf[j+1] === 0x45 && buf[j+2] === 0x4E && buf[j+3] === 0x44) {
        end = j + 8; // IEND + 4 bytes CRC
        break;
      }
    }
    if (end !== -1) {
      const pngBuf = buf.slice(i, end);
      const outPath = `public/img/extracted_logo_${pngCount}.png`;
      fs.writeFileSync(outPath, pngBuf);
      console.log(`Saved ${outPath}, size: ${pngBuf.length}`);
    }
  }
  // JPEG signature: FF D8 FF
  if (buf[i] === 0xFF && buf[i+1] === 0xD8 && buf[i+2] === 0xFF) {
    jpgCount++;
    console.log(`Found JPEG at offset ${i}`);
    let end = -1;
    for (let j = i + 2; j < buf.length - 2; j++) {
      if (buf[j] === 0xFF && buf[j+1] === 0xD9) {
        end = j + 2;
        break;
      }
    }
    if (end !== -1 && end - i > 1000) {
      const jpgBuf = buf.slice(i, end);
      const outPath = `public/img/extracted_logo_${jpgCount}.jpg`;
      fs.writeFileSync(outPath, jpgBuf);
      console.log(`Saved ${outPath}, size: ${jpgBuf.length}`);
    }
  }
}
console.log(`Total PNGs: ${pngCount}, JPEGs: ${jpgCount}`);
