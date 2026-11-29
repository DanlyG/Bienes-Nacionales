const xlsx = require('xlsx');
const wb = xlsx.readFile('C:/Users/Admin/Downloads/INVENTARIO JULIO- DICIEMBRE 2026.xls', { cellStyles: true });
const ws = wb.Sheets['INV. ENERO-JUNIO'];

console.log('--- DETALLE DE PRIMERAS 12 FILAS ---');
for (let r = 1; r <= 12; r++) {
  const cells = [];
  for (let c = 0; c < 14; c++) {
    const colLetra = String.fromCharCode(65 + c);
    const addr = colLetra + r;
    if (ws[addr]) {
      cells.push(`${addr}: ${JSON.stringify(ws[addr].v)} (t:${ws[addr].t}, f:${ws[addr].f || 'none'})`);
    }
  }
  if (cells.length > 0) console.log(`Fila ${r}:`, cells.join(' | '));
}

console.log('--- DETALLE DE FILAS 30 A 45 (CIERRE DE PÁGINA 1 Y COMIENZO DE PÁGINA 2) ---');
for (let r = 30; r <= 45; r++) {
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

console.log('--- MERGES QUE AFECTAN FILAS 1 A 10 Y 31 A 40 ---');
const relevantMerges = (ws['!merges'] || []).filter(m => (m.s.r < 10) || (m.s.r >= 30 && m.s.r <= 45));
relevantMerges.forEach(m => {
  const sCol = String.fromCharCode(65 + m.s.c);
  const eCol = String.fromCharCode(65 + m.e.c);
  console.log(`Merge: ${sCol}${m.s.r + 1}:${eCol}${m.e.r + 1}`);
});

console.log('--- LEYENDA DE INVENTARIO DATA ---');
const wsLeyenda = wb.Sheets['LEYENDA DE INVENTARIO'];
if (wsLeyenda) {
  const dLey = xlsx.utils.sheet_to_json(wsLeyenda, { header: 1, defval: '' });
  dLey.forEach((row, i) => {
    const nonEmp = row.map((c, j) => c ? `[${String.fromCharCode(65+j)}:${c}]` : '').filter(Boolean);
    if (nonEmp.length) console.log(`L${i+1}:`, nonEmp.join(' '));
  });
}
