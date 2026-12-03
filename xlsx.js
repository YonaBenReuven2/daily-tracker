/* Builds real Excel (.xlsx) files in the browser, with no library: a small ZIP writer
   plus SpreadsheetML. Used for the "Download spreadsheet" backup, which is laid out and
   coloured like the family's old "Homeopathy Chart" sheets:
     row 2 weekday, row 3 date (26.11.25), row 4 DOSING CHANGE (dose colour),
     row 5 overall, then one row per item, days left to right, column A frozen,
     a narrow yellow column with the remedy name before the day a new remedy starts. */
(function (root) {
  'use strict';

  // ------------------------------------------------------------------ ZIP
  const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

  async function deflateRaw(u8) {
    if (typeof CompressionStream === 'undefined' || typeof Response === 'undefined') return null;
    try {
      const stream = new Blob([u8]).stream().pipeThrough(new CompressionStream('deflate-raw'));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    } catch (e) { return null; } // older phones: store uncompressed instead
  }

  async function zip(files) { // files: [{ name, data: Uint8Array }] -> Uint8Array
    const enc = new TextEncoder(); const parts = []; const central = []; let offset = 0;
    const now = new Date();
    const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    for (const f of files) {
      const name = enc.encode(f.name); const crc = crc32(f.data);
      let body = await deflateRaw(f.data); let method = 8;
      if (!body || body.length >= f.data.length) { body = f.data; method = 0; }
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
      lh.setUint16(8, method, true); lh.setUint16(10, dosTime, true); lh.setUint16(12, dosDate, true);
      lh.setUint32(14, crc, true); lh.setUint32(18, body.length, true); lh.setUint32(22, f.data.length, true);
      lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      parts.push(new Uint8Array(lh.buffer), name, body);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
      ch.setUint16(10, method, true); ch.setUint16(12, dosTime, true); ch.setUint16(14, dosDate, true);
      ch.setUint32(16, crc, true); ch.setUint32(20, body.length, true); ch.setUint32(24, f.data.length, true);
      ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
      central.push(new Uint8Array(ch.buffer), name);
      offset += 30 + name.length + body.length;
    }
    const cdSize = central.reduce((n, p) => n + p.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
    const all = [...parts, ...central, new Uint8Array(end.buffer)];
    const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0)); let o = 0;
    for (const p of all) { out.set(p, o); o += p.length; }
    return out;
  }

  // ------------------------------------------------------------------ SpreadsheetML
  const BAD_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;
  const xml = s => String(s).replace(BAD_CHARS, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const colName = n => { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
  const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const RNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

  // A cell style is { font: 'Arial'|'Calibri', size, bold, fill: 'FFRRGGBB', border: true, h: 'left'|'center', v: 'top'|'center', wrap: true }
  class Styles {
    constructor() {
      this.fonts = ['<font><sz val="10"/><name val="Arial"/><family val="2"/></font>'];
      this.fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
      this.borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>'];
      this.xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
      this.cache = new Map();
    }
    add(list, x) { let i = list.indexOf(x); if (i < 0) { list.push(x); i = list.length - 1; } return i; }
    id(st) {
      if (!st) return 0;
      const key = JSON.stringify(st); if (this.cache.has(key)) return this.cache.get(key);
      const font = this.add(this.fonts, `<font>${st.bold ? '<b/>' : ''}<sz val="${st.size || 10}"/><color rgb="FF000000"/><name val="${st.font || 'Arial'}"/><family val="2"/></font>`);
      const fill = st.fill ? this.add(this.fills, `<fill><patternFill patternType="solid"><fgColor rgb="${st.fill}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
      const thin = '<color rgb="FF000000"/>';
      const border = st.border ? this.add(this.borders, `<border><left style="thin">${thin}</left><right style="thin">${thin}</right><top style="thin">${thin}</top><bottom style="thin">${thin}</bottom><diagonal/></border>`) : 0;
      const al = (st.h || st.v || st.wrap) ? `<alignment${st.h ? ` horizontal="${st.h}"` : ''}${st.v ? ` vertical="${st.v}"` : ''}${st.wrap ? ' wrapText="1"' : ''}/>` : '';
      const xf = `<xf numFmtId="0" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyFont="1"${fill ? ' applyFill="1"' : ''}${border ? ' applyBorder="1"' : ''}${al ? ' applyAlignment="1">' + al + '</xf>' : '/>'}`;
      const i = this.add(this.xfs, xf); this.cache.set(key, i); return i;
    }
    xml() {
      return HEAD + `<styleSheet xmlns="${NS}">`
        + `<fonts count="${this.fonts.length}">${this.fonts.join('')}</fonts>`
        + `<fills count="${this.fills.length}">${this.fills.join('')}</fills>`
        + `<borders count="${this.borders.length}">${this.borders.join('')}</borders>`
        + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
        + `<cellXfs count="${this.xfs.length}">${this.xfs.join('')}</cellXfs>`
        + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
        + '</styleSheet>';
    }
  }

  // sheet: { name, widths: [colA, colB, ...], rows: [{ ht, cells: [{ v, s }] }], freeze: { cols, rows }, scrollTo: colIndex(1-based), selected }
  function sheetXML(sh, styles) {
    const fc = (sh.freeze && sh.freeze.cols) || 0, fr = (sh.freeze && sh.freeze.rows) || 0;
    const firstCol = Math.max(fc + 1, sh.scrollTo || fc + 1);
    const tl = colName(firstCol) + (fr + 1);
    let view = `<sheetView workbookViewId="0"${sh.selected ? ' tabSelected="1"' : ''}>`;
    if (fc || fr) {
      const pane = fc && fr ? 'bottomRight' : fc ? 'topRight' : 'bottomLeft';
      view += `<pane${fc ? ` xSplit="${fc}"` : ''}${fr ? ` ySplit="${fr}"` : ''} topLeftCell="${tl}" activePane="${pane}" state="frozen"/>`;
      if (fc && fr) view += '<selection pane="topRight"/><selection pane="bottomLeft"/>';
      view += `<selection pane="${pane}" activeCell="${tl}" sqref="${tl}"/>`;
    }
    view += '</sheetView>';
    let cols = ''; const w = sh.widths || [];
    for (let i = 0; i < w.length;) { let j = i; while (j + 1 < w.length && w[j + 1] === w[i]) j++; cols += `<col min="${i + 1}" max="${j + 1}" width="${w[i]}" customWidth="1"/>`; i = j + 1; }
    const rows = sh.rows.map((r, ri) => {
      const n = ri + 1;
      const cells = (r.cells || []).map((c, ci) => {
        if (!c) return '';
        const ref = colName(ci + 1) + n; const s = styles.id(c.s);
        if (c.v == null || c.v === '') return s ? `<c r="${ref}" s="${s}"/>` : '';
        const text = String(c.v).slice(0, 32000);
        return `<c r="${ref}"${s ? ` s="${s}"` : ''} t="inlineStr"><is><t xml:space="preserve">${xml(text)}</t></is></c>`;
      }).join('');
      return `<row r="${n}"${r.ht ? ` ht="${r.ht}" customHeight="1"` : ''}>${cells}</row>`;
    }).join('');
    return HEAD + `<worksheet xmlns="${NS}" xmlns:r="${RNS}"><sheetViews>${view}</sheetViews>`
      + '<sheetFormatPr defaultRowHeight="15.75"/>'
      + (cols ? `<cols>${cols}</cols>` : '') + `<sheetData>${rows}</sheetData>`
      + '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>';
  }

  async function buildWorkbook(sheets) {
    const enc = new TextEncoder(); const styles = new Styles();
    const files = [];
    const add = (name, text) => files.push({ name, data: enc.encode(text) });
    const sheetFiles = sheets.map((sh, i) => sheetXML(sh, styles));
    add('[Content_Types].xml', HEAD + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
      + sheets.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')
      + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>');
    add('_rels/.rels', HEAD + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
    add('xl/workbook.xml', HEAD + `<workbook xmlns="${NS}" xmlns:r="${RNS}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>`
      + sheets.map((s, i) => `<sheet name="${xml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>');
    add('xl/_rels/workbook.xml.rels', HEAD + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')
      + `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
    sheetFiles.forEach((x, i) => add(`xl/worksheets/sheet${i + 1}.xml`, x));
    add('xl/styles.xml', styles.xml());
    return zip(files);
  }

  // ------------------------------------------------------------------ the tracker chart
  // The old sheets' exact colours (the app softens a few of them on screen).
  const OLD_COLOURS = {
    scale: { good: 'FFBDD6EE', fair: 'FFA8D08D', bad: 'FFFFE598', terrible: 'FFFF0000' },
    dose: { none: 'FFB7B7B7', cyan: 'FF00FFFF', magenta: 'FFFF00FF' },
    remedy: 'FFFFFF00',
  };
  const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const META = new Set(['_by', '_at']);
  const argb = hex => { const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); return m ? 'FF' + m[1].toUpperCase() : null; };
  const hasContent = d => !!d && Object.keys(d).some(k => !META.has(k) && d[k] != null && d[k] !== '');
  const addDay = (iso, n) => { const d = new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10) + n)); return d.toISOString().slice(0, 10); };
  const weekday = iso => WEEKDAYS[new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10))).getUTCDay()];
  const shortDate = iso => `${+iso.slice(8, 10)}.${+iso.slice(5, 7)}.${iso.slice(2, 4)}`;

  // days: { 'YYYY-MM-DD': day }, config: the app's config.json. Returns sheets (newest year first).
  function trackerSheets(days, config, opts = {}) {
    const dates = Object.keys(days).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d) && hasContent(days[d])).sort();
    if (!dates.length) return [];
    const thisYear = (opts.today || dates[dates.length - 1]).slice(0, 4);
    const scaleColour = id => OLD_COLOURS.scale[id] || argb(((config.scale || []).find(s => s.id === id) || {}).color);
    const doseColour = id => OLD_COLOURS.dose[id] || argb(((config.doseKinds || []).find(k => k.id === id) || {}).color);
    const label = { font: 'Arial', border: true, h: 'left', v: 'center', wrap: true };
    const cell = { font: 'Arial', border: true, v: 'top', wrap: true };
    const head = { font: 'Arial', h: 'center', v: 'top', wrap: true, fill: 'FFFFFFFF' };
    const years = [...new Set(dates.map(d => d.slice(0, 4)))].sort().reverse();

    return years.map((y, yi) => {
      const inYear = dates.filter(d => d.startsWith(y));
      const all = []; for (let d = inYear[0]; d <= inYear[inYear.length - 1]; d = addDay(d, 1)) all.push(d);
      const used = id => inYear.some(d => { const v = days[d][id]; return v && (v.c || (v.t && String(v.t).trim())); });
      const fields = (config.fields || []).filter(f => used(f.id) || (y === thisYear && f.section !== 'hidden'));
      const hasExtra = inYear.some(d => days[d].extra && String(days[d].extra).trim());

      // column plan: A = labels, then (yellow remedy column)? + day column for each date
      const cols = [];
      all.forEach(d => { const day = days[d] || {}; if (day.remedy) cols.push({ remedy: day.remedy }); cols.push({ date: d, day }); });
      const nRows = 5 + fields.length + (hasExtra ? 1 : 0);
      const rows = Array.from({ length: nRows }, () => ({ cells: [] }));
      rows[3].ht = 111; rows[4].ht = 207.75;
      rows[3].cells[0] = { v: 'DOSING CHANGE', s: { ...label, bold: true } };
      rows[4].cells[0] = { v: 'overall', s: label };
      fields.forEach((f, i) => { rows[5 + i].cells[0] = { v: f.label, s: label }; });
      if (hasExtra) rows[nRows - 1].cells[0] = { v: 'other notes', s: label };

      const widths = [24];
      cols.forEach((col, ci) => {
        const x = ci + 1;
        if (col.remedy) { // narrow yellow column: a new remedy starts the next day
          widths.push(8);
          rows[3].cells[x] = { v: col.remedy, s: { font: 'Calibri', size: 11, bold: true, border: true, v: 'top', wrap: true, fill: OLD_COLOURS.remedy } };
          for (let r = 4; r < nRows; r++) rows[r].cells[x] = { s: { ...cell, fill: OLD_COLOURS.remedy } };
          return;
        }
        widths.push(12.63);
        const day = col.day;
        rows[1].cells[x] = { v: weekday(col.date), s: { ...head, bold: true } };
        rows[2].cells[x] = { v: shortDate(col.date), s: head };
        const dose = day.dose || {};
        rows[3].cells[x] = { v: dose.t || '', s: { font: 'Calibri', size: 11, bold: true, border: true, v: 'top', wrap: true, fill: dose.k ? doseColour(dose.k) : undefined } };
        const ov = day.overall || {};
        rows[4].cells[x] = { v: ov.t || '', s: { ...cell, fill: ov.c ? scaleColour(ov.c) : undefined } };
        fields.forEach((f, i) => { const v = day[f.id] || {}; rows[5 + i].cells[x] = { v: v.t || '', s: { ...cell, fill: v.c ? scaleColour(v.c) : undefined } }; });
        if (hasExtra) rows[nRows - 1].cells[x] = { v: day.extra || '', s: cell };
      });
      // tidy styles: drop undefined fills so identical styles share one entry
      rows.forEach(r => r.cells.forEach(c => { if (c && c.s && !c.s.fill) delete c.s.fill; }));
      return { name: y, widths, rows, freeze: { cols: 1, rows: 4 }, scrollTo: Math.max(2, cols.length + 1 - 6), selected: yi === 0 };
    });
  }

  async function trackerWorkbook(days, config, opts) { return buildWorkbook(trackerSheets(days, config, opts)); }

  const api = { buildWorkbook, trackerSheets, trackerWorkbook, zip, crc32, colName };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.XLSX = api;
})(typeof window !== 'undefined' ? window : globalThis);
