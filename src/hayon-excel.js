// Export Excel des contrôles hayon au format du tableau de DHOLLIANDA (onglet « JAN26 » de Maëva) — Fabian 2026-12-07.
// Mêmes colonnes, même place (titre en D2, nombre de véhicules en C9, AUJOURDHUI() en I10, en-têtes ligne 11, données dès la ligne 12),
// mêmes couleurs sur « Prochain contrôle » (rouge dépassé, orange 30 jours ou moins, vert au-delà). Les dates sont celles de l'appli,
// à jour à chaque export. Aucune librairie extérieure : le fichier .xlsx (un zip de quelques XML) est écrit ici.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api; else root.HayonExcel = api;
})(typeof self !== "undefined" ? self : this, function () {
  // Ce que seule la liste de Maëva connaît (23/11/2026), par plaque sans tirets : [exploitant (0 = CITYDROP), n° de série, 1ère MEC, véhicule, marque du hayon].
  const REF = {"GW404LM":[0,0,"2024-04-18","*MOV - H"],"GS775RV":["DRIVALIA"],"HC050CQ":[0,0,"2025-02-26","*MAST - H","?"],"GW961LL":[0,0,"2024-04-18","*MOV - H"],"GW921LL":[0,0,"2024-04-18","*MOV - H","DHLC"],"HB888SR":[0,0,"2025-02-04","*MAST - H"],"GG606MC":[0,22013499,"2022-05-23","MOV - H"],"GV416GG":[0,23095036,"2024-02-22","DAILY - H"],"GV812LK":[0,23095021,"2024-02-29","DAILY - H"],"GW644LM":[0,0,"2024-04-18","*MOV - H"],"HG896VX":[0,0,"2025-11-26"],"GS693SG":["DRIVALIA"],"GG563XW":[0,22013502,"2022-06-15","MOV - H"],"GV796GG":[0,23095035,"2024-02-22","DAILY - H"],"GS775SE":["DRIVALIA"],"GG575MC":[0,22013501,"2022-05-23","MOV - H"],"GW163LM":[0,0,"2024-04-18","*MOV - H"],"GV954GG":[0,23095051,"2024-02-22","DAILY - H"],"HG069GW":[0,0,"2025-10-22","DAILY - H","DHLC"],"HG162QQ":[0,0,"2025-11-17","DAILY - H","DHLC.08"],"GS835SC":["DRIVALIA"],"GV071GW":[0,0,"2024-02-23","DAILY - H","DHLC.750"],"GG593MC":[0,22013500,"2022-05-23","MOV - H"],"GS911SJ":["DRIVALIA"],"GW540LK":[0,24011770,"2024-04-18","*MOV - H","DHLCP.10"],"HG935PA":[0,0,"2025-10-22","DAILY - H","DHLC.08"],"HJ402CH":[0,0,"2026-02-10"],"GS741SG":["DRIVALIA"],"GS480SC":["DRIVALIA"],"HB218VD":[0,0,"2025-02-07","*MAST - H"],"HG395GW":[0,0,"2025-10-22","DAILY - H","DHLC.08"],"HJ117EW":[0,0,"2026-02-17"],"HJ326DB":[0,0,"2026-02-03"],"GS101SK":["DRIVALIA"],"GG732QH":[0,22013504,"2022-05-31","MOV - H"],"GS452RY":["DRIVALIA"],"HJ432DB":[0,0,"2026-02-03"],"GS118SG":["DRIVALIA"],"HJ661CH":[0,0,"2026-02-10"],"HB595VE":[0,0,"2025-02-07","*MAST - H"],"GS054SD":["DRIVALIA"],"GS487PR":["DRIVALIA"],"HJ527EW":[0,0,"2026-02-17"],"GS485RT":["DRIVALIA"],"GS230RY":["DRIVALIA"],"HJ888CM":[0,0,"2026-02-10"],"GS303RY":["DRIVALIA"],"GW482LM":[0,0,"2024-04-18","*MOV- H"],"GG619MC":[0,0,"2022-05-23","MOV - H"],"HB730SR":[0,0,"2025-02-04","*MAST - H"],"GW815LM":[0,23095204,"2024-04-18","*MOV - H","DHLC.08"],"HC583FE":[0,0,"2025-03-03","*MAST - H"],"GW008LM":[0,0,"2024-04-18","*MOV - H"],"GS243RZ":["DRIVALIA"],"HC305AR":[0,0,"2025-02-21","*MAST - H","DHLCP.10"],"HG914EL":[0,25024837,"2025-10-22","DAILY - H","DHLC.08"],"HC484FE":[0,0,"2025-03-03","*MAST - H"],"HG511GV":[0,0,"2025-10-22","DAILY - H"],"GW401LK":[0,24011769,"2024-04-18","*MOV - H","DHLC.08"],"HG298GV":[0,0,"2025-10-22","DAILY - H","DHLC.08"],"GG636MC":[0,22013503,"2022-05-23","MOV - H"],"HC364FE":[0,0,"2025-03-03","*MAST - H"],"GS080SG":["DRIVALIA"],"GG586MC":[0,22010126,"2022-05-23","MOV - H ABN"],"HJ699EW":[0,0,"2026-01-28"],"HG624EM":[0,0,"2025-10-22","DAILY - H","?"],"HJ535CH":[0,0,"2026-02-10"],"HB502SR":[0,0,"2025-02-04","*MAST - H"],"HC351AX":[0,0,"2025-02-24","*MAST - H","?"],"HJ844EV ":[0,0,"2026-02-17"],"HG939EM":[0,0,"2025-10-22","DAILY - H","DHLC.08"],"GS279RY":["DRIVALIA"],"HG076EN":[0,0,"2025-10-22","DAILY - H","DHLC"],"HG308LK":[0,0,"2025-10-22","DAILY - H","?"],"HG293EM":[0,0,"2025-10-22","DAILY - H","DHLC.08"],"HG192GW":[0,0,"2025-10-22","DAILY - H","?"],"GV603GG":[0,23095052,"2024-02-22","DAILY - H"],"GW285LM":[0,24011767,"2024-04-18","*MOV - H","DHLC"],"HG995EL":[0,0,"2025-10-22","DAILY - H","?"],"HC161CP":[0,0,"2025-02-26","*MAST - H"],"HG216LK":[0,0,"2025-10-22","DAILY - H","?"],"HG538GW":[0,0,"2025-10-22","DAILY - H","DHLC"],"HG820PA":[0,0,"2025-10-22","DAILY - H","DHLC.08"],"GV062GG":[0,23095042,"2024-02-22","DAILY - H"],"HG793EM":[0,0,"2025-10-22","DAILY - H","DHLC"],"HG480EM":[0,0,"2025-10-22","DAILY - H"],"HC397CP":[0,0,"2025-02-26","*MAST - H"],"HB767VE":[0,0,"2025-02-07","*MAST - H","DHLC"],"GW062LM":[0,0,"2024-04-18","*MOV - H","DHLC"],"HC282BV":[0,0,"2025-02-25","*MAST - H"],"HG062VY":[0,0,"2025-11-26"],"HG700VX":[0,0,"2025-11-26"],"HG642GV":[0,0,"2025-10-22","DAILY - H","?"],"HG790GV":[0,0,"2025-10-22","DAILY - H","DHLC"],"HG699QQ":[0,0,"2025-11-17","DAILY - H"]};
  const HEADER = ["Immat", "exploitant", "Numéro de série", "Mec", "Véhicule", "Marque", "Date dernier contrôle", "Prochain contrôle", "Nb de jours", "Date rdv", "Etat", "Commentaires"];
  const MONTHS = ["JAN", "FEV", "MARS", "AVR", "MAI", "JUIN", "JUIL", "AOUT", "SEPT", "OCT", "NOV", "DEC"];
  const FIRST_ROW = 12;
  const key = (plate) => String(plate || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  // Excel compte les jours depuis le 30/12/1899.
  const serial = (iso) => (iso ? Math.round((Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 86400000) : null);
  const xml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
  const col = (i) => String.fromCharCode(65 + i);
  const sheetName = (todayIso) => MONTHS[+todayIso.slice(5, 7) - 1] + todayIso.slice(2, 4);
  const TO_PLAN = ["depasse", "urgent", "bientot", "inconnu"];
  // rows = D.hayonFollowUp(...) (déjà triés du plus urgent au plus tranquille). scope « todo » : à programmer + RDV posés ; « all » : tous les suivis.
  function pick(rows, scope) {
    const followed = rows.filter((r) => !r.horsFlotte);
    return scope === "all" ? followed : followed.filter((r) => r.booked || TO_PLAN.includes(r.level));
  }
  // Une ligne du tableau, dans l'ordre des colonnes A → L.
  function line(r, metabase) {
    const ref = REF[key(r.plaque)] || [];
    const mb = metabase && metabase.get ? metabase.get(key(r.plaque)) || metabase.get(r.plaque) : null;
    const notes = [];
    if (r.booked && r.booked.site) notes.push("RDV à " + r.booked.site);
    if (r.enPanne) notes.push("En panne dans Metabase");
    if (r.notDone) notes.push("Pas fait le " + r.notDone.date.split("-").reverse().join("/"));
    if (r.dateAuto) notes.push("Nouveau véhicule : 180 jours comptés depuis son arrivée");
    if (!r.lastControl) notes.push("Date du dernier contrôle inconnue");
    return {
      immat: key(r.plaque), exploitant: ref[0] || "CITYDROP", serie: ref[1] || "", mec: ref[2] || "",
      vehicule: ref[3] || (mb && mb.code) || r.metabaseCode || "", marque: ref[4] || "",
      last: r.lastControl || "", next: r.nextDue || "", days: r.daysLeft, rdv: (r.booked && r.booked.date) || "",
      etat: r.booked ? "RDV POSÉ" : TO_PLAN.includes(r.level) ? "À PROGRAMMER" : "", notes: notes.join(" · "),
    };
  }

  function sheetXml(lines, todayIso) {
    const strings = [], index = new Map();
    const s = (v) => { v = String(v); if (!index.has(v)) { index.set(v, strings.length); strings.push(v); } return index.get(v); };
    const cells = new Map(); // ligne -> [xml des cellules]
    const put = (ref, inner, style, type) => {
      const row = +ref.replace(/\D/g, "");
      if (!cells.has(row)) cells.set(row, []);
      cells.get(row).push(`<c r="${ref}"${style ? ` s="${style}"` : ""}${type ? ` t="${type}"` : ""}>${inner}</c>`);
    };
    const text = (ref, v, style) => (v === "" || v == null ? put(ref, "", style) : put(ref, `<v>${s(v)}</v>`, style, "s"));
    const num = (ref, v, style, formula) => put(ref, (formula ? `<f${formula.ca ? ' ca="1"' : ""}>${xml(formula.f)}</f>` : "") + (v == null || v === "" ? "" : `<v>${v}</v>`), style);
    // En-tête comme celui de Maëva (sans les téléphones et adresses de l'équipe).
    text("D2", "CITY DROP", 2); ["E2", "F2", "G2"].forEach((r) => put(r, "", 2));
    text("A4", "Maëva DUCAM", 3);
    text("G4", "facturation mensuelle", 4); ["H4", "I4", "J4", "G5", "H5", "I5", "J5"].forEach((r) => put(r, "", 4));
    text("L4", "Pour le reste Bdc obligatoire", 5); put("L5", "", 5);
    text("C9", `${lines.length} Vehicules`);
    num("I10", serial(todayIso), 1, { f: "TODAY()", ca: true });
    HEADER.forEach((h, i) => text(col(i) + "11", h, i === 11 ? 7 : 6));
    lines.forEach((l, i) => {
      const n = FIRST_ROW + i;
      text("A" + n, l.immat, 8); text("B" + n, l.exploitant, 8); l.serie ? num("C" + n, l.serie, 8) : put("C" + n, "", 8);
      num("D" + n, serial(l.mec), 9); text("E" + n, l.vehicule, 8); text("F" + n, l.marque, 8);
      num("G" + n, serial(l.last), 9);
      num("H" + n, serial(l.next), 9, l.last ? { f: `IF(G${n}="","",G${n}+180)` } : null);
      num("I" + n, l.days, 10, l.last ? { f: `IF(H${n}="","",H${n}-$I$10)`, ca: true } : null);
      num("J" + n, serial(l.rdv), 9); text("K" + n, l.etat, 8); text("L" + n, l.notes, 11);
    });
    const last = Math.max(FIRST_ROW, FIRST_ROW + lines.length - 1);
    const rowsXml = [...cells.keys()].sort((a, b) => a - b).map((r) => `<row r="${r}"${r === 11 ? ' ht="27.6" customHeight="1"' : ""}>${cells.get(r).join("")}</row>`).join("");
    const widths = [[1, 2, 11.44], [3, 3, 21], [4, 4, 12.33], [5, 6, 11.44], [7, 7, 13.33], [8, 10, 11.55], [11, 11, 14.5], [12, 12, 45.33]];
    const cf = [["$I12<0", 0, 1], ["$I12<30", 1, 2], ["$I12=30", 1, 3], ["$I12>30", 2, 4]].map(([f, dxf, p]) => `<cfRule type="expression" dxfId="${dxf}" priority="${p}"><formula>${xml(f)}</formula></cfRule>`).join("");
    const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><dimension ref="A2:L${last}"/><sheetViews><sheetView tabSelected="1" zoomScale="90" zoomScaleNormal="90" workbookViewId="0"/></sheetViews><sheetFormatPr baseColWidth="10" defaultColWidth="11.44" defaultRowHeight="14.4"/><cols>${widths.map(([a, b, w]) => `<col min="${a}" max="${b}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${rowsXml}</sheetData><autoFilter ref="A11:L${last}"/><mergeCells count="3"><mergeCell ref="D2:G2"/><mergeCell ref="G4:J5"/><mergeCell ref="L4:L5"/></mergeCells><conditionalFormatting sqref="H${FIRST_ROW}:H${last}">${cf}</conditionalFormatting><pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>`;
    const shared = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.length}" uniqueCount="${strings.length}">${strings.map((v) => `<si><t xml:space="preserve">${xml(v)}</t></si>`).join("")}</sst>`;
    return { sheet, shared, last };
  }

  const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="4"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="14"/><name val="Arial"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Arial"/><family val="2"/></font></fonts><fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF4B183"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFFF00"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFBE4D5"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="3"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="medium"><color indexed="64"/></left><right style="medium"><color indexed="64"/></right><top style="medium"><color indexed="64"/></top><bottom/><diagonal/></border><border><left style="thin"><color indexed="64"/></left><right style="thin"><color indexed="64"/></right><top style="thin"><color indexed="64"/></top><bottom style="thin"><color indexed="64"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="12"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="2" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf><xf numFmtId="0" fontId="0" fillId="3" borderId="0" xfId="0" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="2" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf><xf numFmtId="14" fontId="0" fillId="0" borderId="2" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf><xf numFmtId="1" fontId="0" fillId="0" borderId="2" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="2" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="left"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><dxfs count="3"><dxf><fill><patternFill><bgColor rgb="FFFF0000"/></patternFill></fill></dxf><dxf><fill><patternFill><bgColor rgb="FFFFC000"/></patternFill></fill></dxf><dxf><fill><patternFill><bgColor rgb="FF92D050"/></patternFill></fill></dxf></dxfs></styleSheet>`;

  // ---------- zip « stocké » (sans compression) : assez pour un petit classeur, lu par Excel, Google Sheets, LibreOffice ----------
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (bytes) => { let c = 0xffffffff; for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zip(files) {
    const enc = new TextEncoder(), parts = [], central = [];
    let offset = 0;
    const header = (size) => { const b = new Uint8Array(size); return [b, new DataView(b.buffer)]; };
    files.forEach(({ name, data }) => {
      const nameBytes = enc.encode(name), bytes = enc.encode(data), crc = crc32(bytes);
      const [local, lv] = header(30);
      lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true); lv.setUint16(8, 0, true);
      lv.setUint16(10, 0, true); lv.setUint16(12, 0x21, true); lv.setUint32(14, crc, true); lv.setUint32(18, bytes.length, true);
      lv.setUint32(22, bytes.length, true); lv.setUint16(26, nameBytes.length, true); lv.setUint16(28, 0, true);
      const [cen, cv] = header(46);
      cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true); cv.setUint16(12, 0, true); cv.setUint16(14, 0x21, true); cv.setUint32(16, crc, true);
      cv.setUint32(20, bytes.length, true); cv.setUint32(24, bytes.length, true); cv.setUint16(28, nameBytes.length, true);
      cv.setUint32(42, offset, true);
      parts.push(local, nameBytes, bytes); central.push(cen, nameBytes);
      offset += 30 + nameBytes.length + bytes.length;
    });
    const size = central.reduce((n, b) => n + b.length, 0);
    const [end, ev] = header(22);
    ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
    ev.setUint32(12, size, true); ev.setUint32(16, offset, true);
    const all = [...parts, ...central, end], out = new Uint8Array(all.reduce((n, b) => n + b.length, 0));
    let at = 0; all.forEach((b) => { out.set(b, at); at += b.length; });
    return out;
  }

  // Le classeur complet (Uint8Array). todayIso = "YYYY-MM-DD".
  function workbook(rows, { todayIso, metabase, scope = "todo" } = {}) {
    const lines = pick(rows, scope).map((r) => line(r, metabase));
    const name = sheetName(todayIso);
    const { sheet, shared, last } = sheetXml(lines, todayIso);
    const NS = "http://schemas.openxmlformats.org";
    return { count: lines.length, bytes: zip([
      { name: "[Content_Types].xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>` },
      { name: "_rels/.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
      { name: "xl/workbook.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${name}'!$A$11:$L$${last}</definedName></definedNames><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>` },
      { name: "xl/_rels/workbook.xml.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${NS}/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId3" Type="${NS}/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>` },
      { name: "xl/worksheets/sheet1.xml", data: sheet },
      { name: "xl/styles.xml", data: STYLES },
      { name: "xl/sharedStrings.xml", data: shared },
    ]) };
  }
  return { workbook, pick, line, sheetName, serial, crc32, HEADER };
});
