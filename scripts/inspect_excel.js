const xlsx = require('xlsx');
const wb = xlsx.readFile('C:/Users/Admin/Downloads/INVENTARIO JULIO- DICIEMBRE 2026.xls', { cellStyles: true });
console.log('Sheet names:', wb.SheetNames);
for (const sheetName of wb.SheetNames) {
  const ws = wb.Sheets[sheetName];
  console.log('==============================================');
  console.log('SHEET:', sheetName);
  console.log('Range:', ws['!ref']);
  console.log('Cols:', JSON.stringify(ws['!cols']));
  if (ws['!rows']) {
    console.log('Sample row heights (first 15):', ws['!rows'].slice(0, 15));
  }
  console.log('Merges count:', ws['!merges'] ? ws['!merges'].length : 0);
  if (ws['!merges']) {
    console.log('Sample merges:', ws['!merges'].slice(0, 10));
  }

  const data = xlsx.utils.sheet_to_json(ws, { header: 1, defval: '' });
  console.log('Total rows:', data.length);
  for (let r = 0; r < Math.min(data.length, 35); r++) {
    const row = data[r];
    const nonEmpties = [];
    for (let c = 0; c < row.length; c++) {
      if (row[c] !== '' && row[c] !== undefined) {
        nonEmpties.push(`[${String.fromCharCode(65 + c)}${r + 1}: ${String(row[c]).substring(0, 50)}]`);
      }
    }
    if (nonEmpties.length > 0) {
      console.log(`R${r + 1}: ${nonEmpties.join(' | ')}`);
    }
  }
}
