const xlsx = require('xlsx');
const wb = xlsx.readFile('C:/Users/Admin/Downloads/INVENTARIO JULIO- DICIEMBRE 2026.xls', { cellStyles: true });
const ws = wb.Sheets['INV. ENERO-JUNIO'];

console.log('--- DETALLE DE FILAS 46 A 55 ---');
for (let r = 46; r <= 55; r++) {
  const cells = [];
  for (let c = 0; c < 14; c++) {
    const colLetra = String.fromCharCode(65 + c);
    const addr = colLetra + r;
    if (ws[addr]) {
      cells.push(`${addr}: ${JSON.stringify(ws[addr].v)} (f:${ws[addr].f || 'none'})`);
    }
  }
  if (cells.length > 0) console.log(`Fila ${r}:`, cells.join(' | '));
}

console.log('--- MERGES ALREDEDOR DE R19-R22 Y R46-R50 ---');
const merges = (ws['!merges'] || []).filter(m => (m.s.r >= 18 && m.s.r <= 22) || (m.s.r >= 44 && m.s.r <= 50));
merges.forEach(m => {
  const sCol = String.fromCharCode(65 + m.s.c);
  const eCol = String.fromCharCode(65 + m.e.c);
  console.log(`Merge: ${sCol}${m.s.r + 1}:${eCol}${m.e.r + 1}`);
});
