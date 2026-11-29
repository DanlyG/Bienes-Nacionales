const xlsx = require('../node_modules/xlsx');
const wb = xlsx.readFile('./data/INVENTARIO_ORIGINAL.xls', { cellStyles: true });
console.log('SheetNames:', wb.SheetNames);
for (const sName of wb.SheetNames) {
  const ws = wb.Sheets[sName];
  console.log(`\n=== SHEET: ${sName} ===`);
  console.log('margins:', ws['!margins']);
  console.log('printHeader:', ws['!printHeader']);
  console.log('type:', ws['!type']);
  // Inspect first 10 cells style
  for (let r = 1; r <= 15; r++) {
    for (let c = 0; c < 12; c++) {
      const addr = String.fromCharCode(65 + c) + r;
      const cell = ws[addr];
      if (cell && cell.s) {
        // print font and fill
        console.log(`${addr}: font=${JSON.stringify(cell.s.font)}, fill=${JSON.stringify(cell.s.fill)}, alignment=${JSON.stringify(cell.s.alignment)}, numFmt=${cell.z || cell.s.numFmt}`);
      }
    }
  }
}
