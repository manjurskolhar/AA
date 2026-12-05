import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';

export const TEMPLATE_COLUMNS = [
  { header: 'Student ID', key: 'student_no', width: 16 },
  { header: 'Name', key: 'name', width: 28 },
  { header: 'Program', key: 'program', width: 22 },
  { header: 'Email', key: 'email', width: 30 },
  { header: 'Phone', key: 'phone', width: 18 },
  { header: 'Level', key: 'level', width: 10 },
];

/**
 * Header text -> field. University systems name columns differently and often in Arabic, so headers are compared
 * after norm(): case, spaces, punctuation and Arabic letter variants are ignored.
 */
const ALIAS_LIST = {
  student_no: [
    'Student ID', 'Student No', 'Student Number', 'ID', 'University ID', 'Academic ID', 'Reg No', 'Registration No',
    'Registration Number', 'Roll No', 'الرقم الجامعي', 'رقم الطالب', 'الرقم الأكاديمي', 'رقم القيد',
  ],
  name: [
    'Name', 'Student Name', 'Full Name', 'Name (English)', 'English Name', 'Name (Arabic)', 'Arabic Name',
    'الاسم', 'اسم الطالب', 'الاسم الكامل',
  ],
  program: ['Program', 'Programme', 'Program Code', 'Major', 'Specialization', 'Specialty', 'التخصص', 'البرنامج'],
  department: ['Department', 'Dept', 'القسم'],
  college: ['College', 'الكلية'],
  campus: ['Campus', 'Branch', 'المقر', 'الفرع'],
  email: ['Email', 'E-mail', 'Email Address', 'Mail', 'البريد الإلكتروني', 'البريد الالكتروني', 'الإيميل'],
  phone: [
    'Phone', 'Mobile', 'Phone Number', 'Mobile Number', 'Mobile No', 'Contact', 'Contact Number',
    'الجوال', 'رقم الجوال', 'الهاتف', 'رقم الهاتف',
  ],
  level: ['Level', 'Year', 'Study Level', 'Academic Level', 'المستوى', 'المستوى الدراسي'],
  earned_hours: [
    'Earned Hours', 'Earned Credits', 'Earned Credit Hours', 'Completed Hours', 'Passed Hours',
    'الساعات المكتسبة', 'الساعات المجتازة', 'الساعات المنجزة',
  ],
  gpa: ['GPA', 'CGPA', 'Cumulative GPA', 'المعدل', 'المعدل التراكمي'],
  status: ['Status', 'Academic Status', 'Student Status', 'الحالة', 'حالة الطالب', 'الحالة الأكاديمية'],
};

/** Lower-case, drop spaces/punctuation/Arabic diacritics, and fold Arabic letter variants (أ إ آ -> ا, ة -> ه, ى -> ي). */
export const norm = (s) => String(s ?? '')
  .normalize('NFKC')
  .toLowerCase()
  .replace(/[ً-ٰٟـ]/g, '')
  .replace(/[أإآ]/g, 'ا')
  .replace(/ة/g, 'ه')
  .replace(/ى/g, 'ي')
  .replace(/[^\p{L}\p{N}]/gu, '');

const ALIASES = Object.fromEntries(
  Object.entries(ALIAS_LIST).flatMap(([field, names]) => names.map((n) => [norm(n), field])),
);

const HEADER_SEARCH_ROWS = 40;

// "Academic Advisor Info" block above the student table: label in one cell, value in the next.
const ADVISOR_LABELS = Object.fromEntries(Object.entries({
  id: ['ID', 'Advisor ID', 'Employee ID', 'الرقم', 'الرقم الوظيفي'],
  name: ['Name', 'Advisor Name', 'الاسم', 'اسم المرشد'],
  college: ['College', 'الكلية'],
  department: ['Department', 'القسم'],
  email: ['E-Mail', 'Email', 'البريد الإلكتروني', 'البريد الالكتروني'],
  current_term: ['Current Term', 'الفصل الحالي'],
  next_term: ['Next Term', 'الفصل القادم', 'الفصل التالي'],
}).flatMap(([k, names]) => names.map((n) => [norm(n), k])));

function readAdvisorBlock(rows) {
  const info = {};
  for (const { cells } of rows) {
    const filled = cells.map((c) => String(c ?? '').trim()).filter(Boolean);
    if (filled.length < 1 || filled.length > 2) continue;
    const key = ADVISOR_LABELS[norm(filled[0])];
    if (key && !info[key] && filled[1]) info[key] = filled[1];
  }
  if (info.email && !/^[^\s@]+@[^\s@]+$/.test(info.email)) delete info.email;
  return info.email || info.department ? info : null;
}

// ---------- Text decoding ----------

const isUtf8 = (buf) => {
  try { new TextDecoder('utf-8', { fatal: true }).decode(buf); return true; } catch { return false; }
};

/** Decode text from a file: honours a BOM or declared charset, else UTF-8, else Arabic Windows (cp1256). */
function decodeText(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf.subarray(2));
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf.subarray(2));
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return new TextDecoder('utf-8').decode(buf.subarray(3));
  const head = buf.subarray(0, 4096).toString('latin1');
  const declared = /charset\s*=\s*["']?([\w-]+)/i.exec(head)?.[1]?.toLowerCase();
  if (declared && !/^utf-?8$/.test(declared)) {
    try { return new TextDecoder(declared).decode(buf); } catch { /* unknown label: fall through */ }
  }
  if (isUtf8(buf)) return buf.toString('utf8');
  return new TextDecoder('windows-1256').decode(buf);
}

// ---------- Format readers: each returns rows as { n: row number, cells: string[] } ----------

const ENTITIES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decodeEntities = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') {
    const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
  }
  return ENTITIES[e.toLowerCase()] ?? m;
});
// A cell holding only an icon (such as the Status warning sign) is read from the image's alt or title text.
const htmlCellText = (html) => {
  const text = decodeEntities(html.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
  if (text) return text;
  const img = /<img\b[^>]*?\b(?:alt|title)\s*=\s*(["'])(.*?)\1/i.exec(html);
  return img ? decodeEntities(img[2]).replace(/\s+/g, ' ').trim() : '';
};

/**
 * Rows of every table in an HTML page, in order. Many "Excel" exports from student information systems are HTML
 * pages (often saved as .xls), with a title above the table and the header repeated on each printed page.
 */
function readHtml(text) {
  const html = text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, '');
  const rows = [];
  const rowRe = /<tr\b[^>]*>([\s\S]*?)(?=<tr\b|<\/table>|$)/gi;
  let m;
  while ((m = rowRe.exec(html))) {
    const cells = [];
    const cellRe = /<(td|th)\b([^>]*)>([\s\S]*?)(?=<t[dh]\b|<\/tr>|$)/gi;
    let c;
    while ((c = cellRe.exec(m[1]))) {
      cells.push(htmlCellText(c[3]));
      const span = Math.min(Number(/colspan\s*=\s*["']?(\d+)/i.exec(c[2])?.[1] || 1), 50);
      for (let i = 1; i < span; i++) cells.push('');
    }
    if (cells.length) rows.push({ n: rows.length + 1, cells });
  }
  if (!rows.length) throw new Error('no table was found in the file');
  return rows;
}

/** CSV / tab-separated text, with the delimiter detected from the first lines. */
function readDelimited(text) {
  const sample = text.split(/\r?\n/).slice(0, 20).join('\n');
  const delim = ['\t', ';', ','].map((d) => [d, sample.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let cells = [];
  let cell = '';
  let quoted = false;
  let n = 1;
  const endRow = () => {
    cells.push(cell.trim());
    if (cells.some(Boolean)) rows.push({ n, cells });
    cells = []; cell = ''; n++;
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch;
    } else if (ch === '"' && !cell.trim()) quoted = true;
    else if (ch === delim) { cells.push(cell.trim()); cell = ''; } else if (ch === '\n') endRow();
    else if (ch !== '\r') cell += ch;
  }
  if (cell || cells.length) endRow();
  return rows;
}

function excelCellText(cell) {
  const v = cell.value;
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if (v.text) return String(v.text).trim(); // hyperlink
    if (v.richText) return v.richText.map((r) => r.text).join('').trim();
    if (v.result != null) return String(v.result).trim(); // formula
    if (v.error) return '';
  }
  return String(v).trim();
}

/** Each sheet of an .xlsx workbook as its own list of rows. */
async function readXlsxSheets(buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  return wb.worksheets.map((ws) => {
    const rows = [];
    ws.eachRow({ includeEmpty: false }, (row, n) => {
      const cells = [];
      row.eachCell({ includeEmpty: true }, (cell, col) => { cells[col - 1] = excelCellText(cell); });
      rows.push({ n, cells: Array.from(cells, (c) => c ?? '') });
    });
    return rows;
  });
}

/** Words of each PDF page grouped into lines, top of the page first. */
async function pdfLines(buffer) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({
    data: new Uint8Array(buffer), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0,
  });
  try {
    const doc = await task.promise;
    const pages = [];
    for (let i = 1; i <= Math.min(doc.numPages, 200); i++) {
      const page = await doc.getPage(i);
      const { items } = await page.getTextContent();
      const words = items
        .filter((t) => t.str && t.str.trim())
        .map((t) => ({ text: t.str.trim(), x: t.transform[4], y: t.transform[5], w: t.width, h: Math.abs(t.transform[3]) || 10 }));
      words.sort((a, b) => b.y - a.y || a.x - b.x);
      const lines = [];
      for (const wd of words) {
        const line = lines.find((l) => Math.abs(l.y - wd.y) <= Math.max(2, wd.h / 3));
        if (line) line.words.push(wd); else lines.push({ y: wd.y, h: wd.h, words: [wd] });
      }
      for (const l of lines) l.words.sort((a, b) => a.x - b.x);
      pages.push(lines);
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

/**
 * PDF reports have no table structure, only words placed on the page, so the table is rebuilt:
 * 1. the header line is the one naming Student ID and Name; wrapped headings above/below it ("Earned" / "Hours") join it;
 * 2. column bands are the stretches of the page that table text covers, separated by gaps running down the whole table
 *    (cell text is usually left-aligned while headings are centred, so nearest-heading alone puts short values wrongly);
 * 3. each band belongs to the heading centred inside it, or the nearest one;
 * 4. each line with a Student ID is a row; in every other column, lines at normal line spacing form one cell, which
 *    belongs to the row whose Student ID lies within it (cells are often vertically centred, so wrapped text sits
 *    above and below the ID). A cell at the top of a page with no Student ID beside it is the rest of a row split by
 *    the page break. Far-off text (page numbers, footers) is dropped and repeated headers are skipped.
 */
async function readPdf(buffer) {
  const pages = await pdfLines(buffer);
  if (!pages.some((p) => p.length)) {
    throw new Error('this PDF has no readable text (it is probably a scanned image). Export the list as Excel or a web page instead');
  }
  const fieldsOf = (l) => l.words.map((w) => ALIASES[norm(w.text)]);
  const isHeader = (l) => {
    const f = fieldsOf(l);
    return f.includes('student_no') && (f.includes('name') || f.filter(Boolean).length >= 3);
  };
  const nearHeader = (lines, line) => lines.filter((o) => o !== line && Math.abs(o.y - line.y) <= line.h * 1.8
    && o.words.every((w) => !/\d/.test(w.text)));

  let columns = null;
  const body = []; // per page: lines below the header
  for (const lines of pages) {
    const pageBody = [];
    const skip = new Set();
    let seenHeader = false;
    for (const line of lines) {
      if (skip.has(line)) continue;
      if (isHeader(line)) {
        seenHeader = true;
        const near = nearHeader(lines, line);
        near.forEach((o) => skip.add(o));
        pageBody.length = 0; // anything above a header is a title
        if (columns) continue;
        const cells = line.words.map((w) => ({ x0: w.x, x1: w.x + w.w, parts: [{ y: line.y, text: w.text }] }));
        for (const o of near) {
          for (const w of o.words) {
            const c = cells.find((cell) => w.x < cell.x1 + 4 && w.x + w.w > cell.x0 - 4);
            if (c) { c.parts.push({ y: o.y, text: w.text }); c.x0 = Math.min(c.x0, w.x); c.x1 = Math.max(c.x1, w.x + w.w); }
            else cells.push({ x0: w.x, x1: w.x + w.w, parts: [{ y: o.y, text: w.text }] });
          }
        }
        cells.sort((a, b) => a.x0 - b.x0);
        columns = cells.map((c) => ({
          x0: c.x0, x1: c.x1, c: (c.x0 + c.x1) / 2,
          text: c.parts.sort((a, b) => b.y - a.y).map((p) => p.text).join(' '),
        }));
        continue;
      }
      if (columns || seenHeader) pageBody.push(line);
    }
    body.push(pageBody);
  }
  if (!columns) return pages.flat().map((l, i) => ({ n: i + 1, cells: l.words.map((w) => w.text) }));

  // Column bands from header cells and full table lines (3+ words), merged where they touch.
  const spans = columns.map((c) => [c.x0, c.x1]);
  for (const l of body.flat()) if (l.words.length >= 3) for (const w of l.words) spans.push([w.x, w.x + w.w]);
  spans.sort((a, b) => a[0] - b[0]);
  const bands = [];
  for (const [x0, x1] of spans) {
    const last = bands[bands.length - 1];
    if (last && x0 <= last[1] + 0.5) last[1] = Math.max(last[1], x1); else bands.push([x0, x1]);
  }
  const dist = (c, [x0, x1]) => (c < x0 ? x0 - c : c > x1 ? c - x1 : 0);
  const columnOf = (w) => {
    const cx = w.x + w.w / 2;
    const band = bands.find(([x0, x1]) => cx >= x0 && cx <= x1) || [w.x, w.x + w.w];
    let best = 0;
    for (let i = 1; i < columns.length; i++) {
      const d = dist(columns[i].c, band) - dist(columns[best].c, band);
      if (d < 0 || (d === 0 && Math.abs(columns[i].c - cx) < Math.abs(columns[best].c - cx))) best = i;
    }
    return best;
  };

  const idCol = columns.findIndex((c) => ALIASES[norm(c.text)] === 'student_no');
  const rows = []; // { cells: [{ y, page, text }[]] } in reading order
  let carry = null; // last row of the previous page: a row split by a page break continues at the next page's top
  body.forEach((lines, page) => {
    const parsed = lines.map((line) => {
      const cells = columns.map(() => []);
      for (const w of line.words) cells[columnOf(w)].push(w.text);
      return { y: line.y, h: line.h, texts: cells.map((parts) => parts.join(' ')) };
    });
    const anchors = parsed.filter((l) => l.texts[idCol])
      .map((l) => ({ y: l.y, row: { cells: columns.map((_, i) => (i === idCol ? [{ page, y: l.y, text: l.texts[idCol] }] : [])) } }));
    if (!parsed.length) return;
    const h = parsed[0].h;
    if (!anchors.length) {
      // No new rows on this page: text at its top is the end of the previous page's last row.
      if (carry) {
        for (const l of parsed) {
          if (parsed[0].y - l.y > h * 8) break;
          l.texts.forEach((t, i) => { if (t && i !== idCol) carry.cells[i].push({ page: page - 0.5, y: l.y, text: t }); });
        }
      }
      return;
    }
    // Line pitch inside a wrapped cell: the most common small gap between a column's consecutive lines.
    const gaps = [];
    columns.forEach((_, i) => {
      const ys = parsed.filter((l) => l.texts[i]).map((l) => l.y);
      for (let k = 1; k < ys.length; k++) if (ys[k - 1] - ys[k] <= h * 2) gaps.push(ys[k - 1] - ys[k]);
    });
    gaps.sort((x, y) => x - y);
    const pitch = gaps.length ? gaps[Math.floor(gaps.length / 2)] : h * 1.2;

    columns.forEach((_, i) => {
      if (i === idCol) return;
      // Cell blocks: a column's lines at normal line spacing belong to one cell.
      const frags = parsed.filter((l) => l.texts[i]).map((l) => ({ y: l.y, text: l.texts[i] }));
      const blocks = [];
      for (const f of frags) {
        const last = blocks[blocks.length - 1];
        if (last && last[last.length - 1].y - f.y <= pitch * 1.2) last.push(f); else blocks.push([f]);
      }
      for (const block of blocks) {
        const top = block[0].y + 2;
        const bottom = block[block.length - 1].y - 2;
        const inside = anchors.filter((an) => an.y <= top && an.y >= bottom);
        const put = (an, f) => an.row.cells[i].push({ page, y: f.y, text: f.text });
        if (inside.length === 1) { block.forEach((f) => put(inside[0], f)); continue; }
        if (inside.length > 1) {
          block.forEach((f) => put(inside.reduce((m, an) => (Math.abs(an.y - f.y) < Math.abs(m.y - f.y) ? an : m)), f));
          continue;
        }
        if (bottom > anchors[0].y && carry) { // above the page's first row: the rest of a row split by the page break
          block.forEach((f) => carry.cells[i].push({ page: page - 0.5, y: f.y, text: f.text }));
          continue;
        }
        const dist = (an) => (an.y > top ? an.y - top : bottom - an.y);
        const near = anchors.reduce((m, an) => (dist(an) < dist(m) ? an : m));
        if (dist(near) <= h * 4) block.forEach((f) => put(near, f)); // otherwise a footer or page number
      }
    });
    anchors.forEach((an) => rows.push(an.row));
    carry = anchors[anchors.length - 1].row;
  });

  const grid = [{ n: 1, cells: columns.map((c) => c.text) }];
  for (const row of rows) {
    // Top to bottom (a split row's first part is on the earlier page); a word broken at a hyphen is rejoined.
    const cells = row.cells.map((parts) => parts
      .sort((a, b) => a.page - b.page || b.y - a.y)
      .reduce((acc, { text }) => (!acc ? text : acc.endsWith('-') ? acc + text : `${acc} ${text}`), ''));
    grid.push({ n: grid.length + 1, cells });
  }
  return grid;
}

/**
 * Old binary Excel (.xls, Excel 97-2003) and OpenDocument (.ods) sheets, read with SheetJS.
 * Cells keep their displayed text (so a GPA shows as 2.90, not 2.9) unless Excel would show a long number in
 * scientific notation (IDs, phone numbers), where the full number is used.
 */
function readWithSheetJs(buffer) {
  const wb = XLSX.read(buffer, { type: 'buffer', cellDates: true, cellFormula: false, cellHTML: false, sheetStubs: false });
  return wb.SheetNames.map((name) => {
    const ws = wb.Sheets[name];
    if (!ws['!ref']) return [];
    const range = XLSX.utils.decode_range(ws['!ref']);
    const rows = [];
    for (let r = range.s.r; r <= Math.min(range.e.r, range.s.r + 20000); r++) {
      const cells = [];
      for (let c = range.s.c; c <= Math.min(range.e.c, range.s.c + 200); c++) {
        const cell = ws[XLSX.utils.encode_cell({ r, c })];
        let text = '';
        if (cell && cell.v != null) {
          if (cell.v instanceof Date) text = cell.v.toISOString().slice(0, 10);
          else if (typeof cell.v === 'number' && (!cell.w || /e[+-]?\d+$/i.test(cell.w))) text = String(cell.v);
          else text = String(cell.w ?? cell.v);
        }
        cells.push(text.trim());
      }
      if (cells.some(Boolean)) rows.push({ n: r + 1, cells });
    }
    return rows;
  });
}

const isOleFile = (b) => b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0; // binary .xls
const isOds = (b) => b.subarray(30, 100).toString('latin1').includes('application/vnd.oasis.opendocument.spreadsheet');

/** Work out the format from the bytes, not the file name: exports are often saved with the wrong extension. */
async function readGrids(buffer) {
  if (buffer.subarray(0, 1024).toString('latin1').includes('%PDF-')) return [await readPdf(buffer)];
  if (isOleFile(buffer) || isOds(buffer)) return readWithSheetJs(buffer); // .ods with its usual 'mimetype' entry first
  if (buffer[0] === 0x50 && buffer[1] === 0x4b) { // ZIP container: .xlsx, or .ods
    let sheets = null;
    try { sheets = await readXlsxSheets(buffer); } catch { /* not .xlsx: try SheetJS */ }
    if (sheets?.some((rows) => rows.length)) return sheets;
    return readWithSheetJs(buffer);
  }
  const text = decodeText(buffer);
  if (/<(table|html|tr)\b/i.test(text.slice(0, 200_000))) return [readHtml(text)];
  return [readDelimited(text)];
}

// ---------- Header detection ----------

function headerMap(cells) {
  const map = {};
  cells.forEach((text, i) => {
    const field = ALIASES[norm(text)];
    if (field && !Object.values(map).includes(field)) map[i] = field;
  });
  return map;
}

/**
 * Read a student list (.xlsx, .xls, .ods, CSV/TSV, PDF, or an HTML table, including HTML saved as .xls).
 * Finds the header row anywhere in the first rows of any sheet and skips title, blank, footer and repeated header rows.
 */
export async function parseStudentSheet(buffer, filename = '', { requireName = true } = {}) {
  const grids = await readGrids(buffer);
  for (const grid of grids) {
    const at = grid.slice(0, HEADER_SEARCH_ROWS).findIndex(({ cells }) => {
      const fields = Object.values(headerMap(cells));
      return fields.includes('student_no') && (!requireName || fields.includes('name'));
    });
    if (at === -1) continue;
    const map = headerMap(grid[at].cells);
    const fields = Object.values(map);
    const rows = [];
    for (const { n, cells } of grid.slice(at + 1)) {
      const obj = { _row: n };
      for (const [i, field] of Object.entries(map)) obj[field] = String(cells[i] ?? '').trim();
      if (!obj.student_no && !obj.name) continue; // blank, title or footer row
      if (ALIASES[norm(obj.student_no)] === 'student_no') continue; // header repeated on a new page
      rows.push(obj);
    }
    return {
      rows, hasProgramColumn: fields.includes('program') || fields.includes('department'), columns: fields,
      advisor: readAdvisorBlock(grid.slice(0, at)),
    };
  }
  throw new Error(requireName
    ? 'could not find the header row. The list needs at least a Student ID (or ID) column and a Name column.'
    : 'could not find the header row. The list needs a Student ID (or ID) column.');
}

export async function buildTemplate(programs) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Students');
  ws.columns = TEMPLATE_COLUMNS;
  ws.getRow(1).font = { bold: true };
  ws.addRow({ student_no: '441000001', name: 'Example Student', program: programs[0]?.code || 'CS', email: 'student@example.edu', phone: '+966500000000', level: '3' });

  const ref = wb.addWorksheet('Programs');
  ref.columns = [
    { header: 'Code', key: 'code', width: 12 },
    { header: 'Program', key: 'name', width: 40 },
  ];
  ref.getRow(1).font = { bold: true };
  programs.forEach((p) => ref.addRow({ code: p.code, name: p.name }));
  return wb.xlsx.writeBuffer();
}

/** Course roster: Student ID is enough for students already in the system; Name and Program let new ones be added. */
export async function buildRosterTemplate() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Course roster');
  ws.columns = [
    { header: 'Student ID', key: 'student_no', width: 16 },
    { header: 'Name', key: 'name', width: 28 },
    { header: 'Program', key: 'program', width: 14 },
  ];
  ws.getRow(1).font = { bold: true };
  ws.addRow({ student_no: '441000101', name: 'Example Student', program: 'CS' });
  return wb.xlsx.writeBuffer();
}
