const ExcelJS = require('../node_modules/exceljs');
const wb = new ExcelJS.Workbook();
const ws = wb.addWorksheet('INV. ENERO-JUNIO', {
  views: [{ state: 'normal', view: 'pageBreakPreview', showGridLines: true }]
});
ws.pageSetup.showGridLines = true;
ws.pageSetup.orientation = 'landscape'; // wait, is original landscape or portrait? Let's check!
ws.pageSetup.paperSize = 9; // A4 or 1: Letter or legal?
ws.rowBreaks = [35, 64];

wb.xlsx.writeBuffer().then(buf => {
  console.log('Buffer generated:', buf.length);
});
