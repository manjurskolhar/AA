// Student lists shaped like real university exports ("Students Information" reports), for upload tests.

export const UNI_HEADERS = ['Sequence', 'ID', 'Name', 'Campus', 'Level', 'Major', 'College', 'Department', 'Earned Hours', 'Mobile', 'GPA', 'Status'];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** HTML report: title above the table, "Earned<br>Hours" heading, header repeated mid-table, and a totals footer. */
export function uniHtml(rows, { repeatHeaderAfter = 1, charset = 'utf-8' } = {}) {
  const head = `<tr>${UNI_HEADERS.map((h) => `<th>${esc(h).replace(' Hours', '<br>Hours')}</th>`).join('')}</tr>`;
  const body = rows.map((r, i) => `${i === repeatHeaderAfter ? head : ''}<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('\n');
  return Buffer.from(`<html><head><meta http-equiv="Content-Type" content="text/html; charset=${charset}">
<style>td { border: 1px solid #999 }</style></head><body>
<h2 align="center">Students Information</h2>
<table border="1">${head}
${body}
<tr><td colspan="12">Total: ${rows.length}</td></tr></table></body></html>`);
}

/** Encode text as Windows Arabic (cp1256), the encoding Excel uses for "CSV" on Arabic Windows. */
export function cp1256(text) {
  const dec = new TextDecoder('windows-1256');
  const map = new Map();
  for (let b = 0x80; b <= 0xff; b++) map.set(dec.decode(Uint8Array.of(b)), b);
  return Buffer.from([...text].map((ch) => (ch.charCodeAt(0) < 0x80 ? ch.charCodeAt(0) : map.get(ch) ?? 0x3f)));
}

/** Smallest valid PDF with text drawn at given positions (Helvetica), one array of items per page. */
export function makePdf(pages, { width = 940, height = 600 } = {}) {
  const pdfStr = (s) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const objs = [];
  const add = (body) => { objs.push(body); return objs.length; };
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const kids = [];
  const pagesRef = objs.length + 1; // reserve the Pages object id
  objs.push(null);
  for (const items of pages) {
    const stream = items.map(({ x, y, text, size = 9 }) => `BT /F1 ${size} Tf ${x} ${y} Td (${pdfStr(text)}) Tj ET`).join('\n');
    const content = add(`<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent ${pagesRef} 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`));
  }
  objs[pagesRef - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  const catalog = add(`<< /Type /Catalog /Pages ${pagesRef} 0 R >>`);
  let out = '%PDF-1.4\n';
  const offsets = [];
  objs.forEach((body, i) => { offsets.push(Buffer.byteLength(out, 'latin1')); out += `${i + 1} 0 obj\n${body}\nendobj\n`; });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

// Column left edges and widths of a printed report, like a browser printing the HTML table.
const COLS = [[20, 55], [75, 65], [140, 150], [290, 70], [360, 40], [400, 100], [500, 110], [610, 90], [700, 45], [745, 80], [825, 30], [855, 60]];
const approxWidth = (text, size = 9) => text.length * size * 0.5;

/**
 * PDF version of the same report: centred headings ("Earned" over "Hours"), left-aligned cell text, a title,
 * page footers, the header repeated on every page, and long cell text wrapped onto a second line.
 * Each row is an array of cells; a cell may be [firstLine, secondLine] to wrap.
 */
export function uniPdf(pagesOfRows) {
  const pages = pagesOfRows.map((rows, p) => {
    const items = [{ x: 400, y: 572, text: 'Students Information', size: 14 }];
    UNI_HEADERS.forEach((h, i) => {
      const [left, w] = COLS[i];
      const parts = h === 'Earned Hours' ? [['Earned', 546], ['Hours', 534]] : [[h, 540]];
      for (const [t, y] of parts) items.push({ x: left + (w - approxWidth(t)) / 2, y, text: t });
    });
    let y = 512;
    for (const row of rows) {
      let wrapped = false;
      row.forEach((cell, i) => {
        const lines = Array.isArray(cell) ? cell : [cell];
        lines.forEach((t, k) => { if (t) items.push({ x: COLS[i][0] + 3, y: y - k * 11, text: String(t) }); });
        if (lines.length > 1) wrapped = true;
      });
      y -= wrapped ? 30 : 18;
    }
    items.push({ x: 440, y: 24, text: `Page ${p + 1} of ${pagesOfRows.length}` });
    return items;
  });
  return makePdf(pages);
}
