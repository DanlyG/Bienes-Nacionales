const xlsx = require('../node_modules/xlsx');
const wb = xlsx.readFile('./data/INVENTARIO_ORIGINAL.xls', { cellStyles: true });
const ws = wb.Sheets['LEYENDA DE INVENTARIO'];
console.log('Cols LEYENDA:', ws['!cols']);
console.log('Merges LEYENDA:', ws['!merges']);
const data = xlsx.utils.sheet_to_json(ws, { header: 1, defval: '' });
data.forEach((row, r) => {
  const line = row.map((v, c) => v ? `[${String.fromCharCode(65 + c)}${r + 1}]=${JSON.stringify(v)}` : '').filter(Boolean).join(' | ');
  if (line) console.log(line);
});
