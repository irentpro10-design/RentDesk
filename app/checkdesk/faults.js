/* What counts as a faulty device. CheckDesk and PriceDesk carry the same copy of this file.
   The list lives in a tab of the stock Sheet, so the shop can change it without touching the program. */
'use strict';
(function (root) {
  const TAB = 'เกณฑ์ราคา';
  const HEAD = ['ชนิด', 'หมวด', 'ชื่อ'];
  const group = (g, names) => names.map(name => ({ group: g, name }));
  const DEFAULTS = {
    battery: 75,
    symptoms: [
      ...group('หน้าจอและสัมผัส', ['จอดำ/เปิดไม่ติด/ค้างโลโก้', 'จอเป็นเส้น/สีเพี้ยน/จุดแสง', 'แตะจอไม่ติด/จอกดเอง', 'จอเผยอ']),
      ...group('แบตและการจ่ายไฟ', ['ชาร์จไม่เข้า/ติดๆ ดับๆ', 'แบตหมดเร็ว/เครื่องดับเอง', 'เครื่องร้อนจัด/แบตบวม']),
      ...group('เมนบอร์ดและระบบ', ['เครื่องปิดเปิดเอง', 'ช็อต/ตกน้ำ/โดนความชื้น', 'เปิดเข้าเครื่องไม่ได้']),
      ...group('กล้อง เสียง ปุ่ม เซ็นเซอร์', ['กล้องเสีย', 'ลำโพง/ไมค์เสีย', 'ปุ่มเปิดเครื่อง/ปุ่มเสียงเสีย', 'สแกนหน้า/นิ้วใช้ไม่ได้']),
      ...group('สัญญาณและการเชื่อมต่อ', ['ซิมไม่มีสัญญาณ', 'ไวไฟ/บลูทูธเปิดไม่ได้', 'สีเครื่องไม่ตรงรุ่น']),
      ...group('สภาพภายนอก', ['ฝาหลังแตก', 'มีตำหนิ'])
    ],
    sales: ['ขายส่ง', 'ขายอะไหล่']
  };
  /* names used before 3.6.1: a saved filter still finds its symptom */
  const renamed = { 'จออ้า': 'จอเผยอ', 'ทัชไม่ติด/กดเอง': 'แตะจอไม่ติด/จอกดเอง', 'แบตไหลเร็ว/% แกว่ง/ดับเอง': 'แบตหมดเร็ว/เครื่องดับเอง', 'รีสตาร์ตเอง': 'เครื่องปิดเปิดเอง', 'บูตไม่ผ่าน/ติด Error': 'เปิดเข้าเครื่องไม่ได้', 'ปุ่ม Power/Volume เสีย': 'ปุ่มเปิดเครื่อง/ปุ่มเสียงเสีย', 'Wi-Fi/Bluetooth เปิดไม่ได้': 'ไวไฟ/บลูทูธเปิดไม่ได้' };
  const copy = c => ({ battery: c.battery, symptoms: c.symptoms.map(s => ({ group: s.group, name: s.name })), sales: c.sales.slice() });
  /* a cell holds several names separated by commas, so a name cannot contain one */
  const clean = v => String(v == null ? '' : v).replace(/,/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  const split = v => String(v == null ? '' : v).split(',').map(x => x.trim()).filter(Boolean);
  const join = list => list.join(', ');
  const unique = (list, key) => list.filter((x, i) => key(x) && list.findIndex(y => key(y) === key(x)) === i);

  /* rows of the tab -> criteria, or null when it is not such a tab */
  function read(rows) {
    const at = (rows || []).findIndex(r => r && HEAD.every((h, i) => String(r[i] || '').trim() === h));
    if (at < 0) return null;
    const out = { battery: 0, symptoms: [], sales: [] };
    for (const r of rows.slice(at + 1)) {
      const kind = String((r && r[0]) || '').trim(), g = clean(r && r[1]), name = clean(r && r[2]);
      if (kind === 'แบตต่ำกว่า') { const n = Number(String(name).replace(/[%\s]/g, '')); if (n > 0 && n <= 100) out.battery = n; }
      else if (kind === 'อาการ' && name) out.symptoms.push({ group: g, name });
      else if (kind === 'ประเภทขาย' && name) out.sales.push(name);
    }
    out.symptoms = unique(out.symptoms, s => s.name); out.sales = unique(out.sales, s => s);
    return out;
  }
  const rows = c => [HEAD, ['แบตต่ำกว่า', '', c.battery || ''], ...c.symptoms.map(s => ['อาการ', s.group, s.name]), ...c.sales.map(s => ['ประเภทขาย', '', s])];

  /* "91%", "91" and 0.91 all mean 91 */
  function percent(v) {
    const m = /\d+(?:\.\d+)?/.exec(String(v == null ? '' : v));
    if (!m) return null;
    const n = Number(m[0]);
    return n <= 1 && !String(v).includes('%') ? Math.round(n * 100) : Math.round(n);
  }
  function reasons(item, c) {
    const out = (item.sym || []).slice(), pct = percent(item.battery);
    if (c.battery && pct != null && pct > 0 && pct < c.battery) out.push('แบต ' + pct + '%');
    return out;
  }
  const isProblemTab = name => /broken|problem|scratch|ปัญหา|ตำหนิ|พัง/i.test(name || '');

  const api = { TAB, HEAD, DEFAULTS, renamed, copy, clean, split, join, read, rows, percent, reasons, isProblemTab };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Faults = api;
})(typeof window !== 'undefined' ? window : globalThis);
