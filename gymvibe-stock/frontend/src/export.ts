export type ExportTable = { title: string; headers: string[]; rows: (string | number)[][] };

const safeFile = (name: string) => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9-]/gi, '-').toLowerCase();
const download = (name: string, blob: Blob) => {
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = safeFile(name.slice(0, name.lastIndexOf('.'))) + name.slice(name.lastIndexOf('.'));
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(href), 1000);
};

export async function exportTable(data: ExportTable, format: 'csv' | 'xlsx' | 'pdf') {
  if (format === 'csv') {
    const value = (cell: string | number) => {
      const text = String(cell);
      const safe = typeof cell === 'string' && /^[\s]*[=+@-]|^[\t\r\n]/.test(text) ? "'" + text : text;
      return '"' + safe.replaceAll('"', '""') + '"';
    };
    const csv = [data.headers, ...data.rows].map(row => row.map(value).join(',')).join('\r\n');
    download(data.title + '.csv', new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
  } else if (format === 'xlsx') {
    const { default: ExcelJS } = await import('exceljs');
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet('GymVibe', { views: [{ state: 'frozen', ySplit: 1 }] });
    sheet.columns = data.headers.map(header => ({ header, width: Math.max(18, header.length + 2) }));
    sheet.addRows(data.rows);
    sheet.getRow(1).font = { bold: true };
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: data.headers.length } };
    const bytes = await book.xlsx.writeBuffer();
    download(data.title + '.xlsx', new Blob([new Uint8Array(bytes)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  } else {
    const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
    const doc = new jsPDF({ orientation: data.headers.length > 6 ? 'landscape' : 'portrait' });
    doc.setFontSize(15);
    doc.text(data.title, 14, 18);
    autoTable(doc, { startY: 23, head: [data.headers], body: data.rows, styles: { fontSize: 8 }, headStyles: { fillColor: [42, 53, 36] } });
    doc.save(safeFile(data.title) + '.pdf');
  }
}
