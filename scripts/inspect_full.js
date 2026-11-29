const xlsx = require('../node_modules/xlsx');
const wb = xlsx.readFile('./data/INVENTARIO_ORIGINAL.xls', { cellStyles: true });
const ws = wb.Sheets['INV. ENERO-JUNIO'];

console.log('--- ROWS 36 TO 50 ---');
for (let r = 36; r <= 50; r++) {
  const rowVals = [];
  for (let c = 0; c < 14; c++) {
    const colL = String.fromCharCode(65 + c);
    const cell = ws[colL + r];
    if (cell && cell.v !== undefined && cell.v !== '') {
      rowVals.push(colL + r + ': ' + JSON.stringify(cell.v));
    }
  }
  console.log('Row ' + r + ' (h:' + (ws['!rows'] && ws['!rows'][r-1] ? ws['!rows'][r-1].hpt : 'def') + '): ' + (rowVals.length ? rowVals.join(' | ') : '<empty>'));
}
