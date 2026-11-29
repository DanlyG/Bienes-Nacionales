const xlsx = require('xlsx');
const wb = xlsx.readFile('C:/Users/Admin/Downloads/INVENTARIO JULIO- DICIEMBRE 2026.xls');
const ws = wb.Sheets['INV. ENERO-JUNIO'];
const data = xlsx.utils.sheet_to_json(ws, { header: 1, defval: '' });
console.log('Total filas en INV. ENERO-JUNIO:', data.length);
for (let r = 0; r < data.length; r++) {
  const row = data[r];
  const h = String(row[7] || '').trim();
  const a = String(row[0] || '').trim();
  if (h.includes('VAN') || h.includes('VIENEN') || a.includes('UNIDAD DE TRABAJO:') || a.includes('RELACIÓN DE INVENTARIO')) {
    console.log(`Fila ${r+1}: A='${a}' | H='${h}' | I='${row[8]}'`);
  }
}
