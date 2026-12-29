/* CheckDesk — Google Sheets device checklist. MIT License. */
'use strict';

/* ================= config ================= */
const CFG = window.RENTING_CONFIG || {};
const BOOKS = {};
/* Opened from RentDesk: accounts and Sheets come from the Hub. Opened alone: config.js and its own sign-in. */
const HUB = window.WORKHUB || null;
if (!HUB) for (const [k, v] of Object.entries(CFG.books || {})) BOOKS[k] = { id: v.id, label: v.label || k };
const TAB_CFG = {
  'thai model': { kind: 'th', label: 'เครื่องไทย', add: true },
  'th/a,zp/a model': { kind: 'th', label: 'เครื่องไทย', add: true },
  'foreign model': { kind: 'fo', label: 'เครื่องนอก', add: true },
  'foriegn(ch/a,ll/a...etc) model': { kind: 'fo', label: 'เครื่องนอก', add: true },
  'mismatch colour': { kind: 'mm', label: 'สีไม่ตรง', add: true },
  'problem phone': { kind: 'pb', label: 'เครื่องมีปัญหา', add: true },
  'broken phone': { kind: 'pb', label: 'เครื่องพัง/มีปัญหา', add: true },
  'visible scratches': { kind: 'sc', label: 'เครื่องมีตำหนิ', add: true },
  'not for sale': { kind: 'ns', label: 'ไม่ขาย', add: true },
  'sales list': { kind: 'sold', label: 'ขายแล้ว', ro: true },
  'sale list': { kind: 'sold', label: 'ขายแล้ว', ro: true },
  'waiting list': { kind: 'wait', label: 'รอขาย', ro: true },
  'รายการตีกลับ': { kind: 'ret', label: 'ตีกลับ', ro: true },
  'รอเช็ค iphone 13': { kind: 'chk', label: 'รอเช็ค iPhone 13', dup: true },
  'เกณฑ์ราคา': { kind: 'rules', label: 'เกณฑ์ราคา', ro: true }
};
const HKEY = { 'items': 'items', 'article description': 'desc', 'sn': 'sn', 'battery': 'battery', 'price': 'price',
  'remark': 'remark', 'unlock status': 'unlock', 'keep place': 'keep', 'found': 'found', 'note': 'note', 'status': 'status', 'origin': 'origin', 'อาการ': 'sym', 'รายละเอียดอาการ': 'detail', 'ประเภทขาย': 'sale' };
const COL_NAME = { desc: 'Article Description', sn: 'SN', found: 'Found', note: 'Note', unlock: 'Unlock Status', price: 'Price', battery: 'Battery', keep: 'Keep Place', remark: 'Remark', status: 'Status', sym: 'อาการ', detail: 'รายละเอียดอาการ', sale: 'ประเภทขาย' };
const MODELS = ['iPhone X','iPhone XR','iPhone XS','iPhone XS Max','iPhone 11','iPhone 11 Pro','iPhone 11 Pro Max',
  'iPhone 12 mini','iPhone 12','iPhone 12 Pro','iPhone 12 Pro Max','iPhone 13 mini','iPhone 13','iPhone 13 Pro','iPhone 13 Pro Max',
  'iPhone 14','iPhone 14 Plus','iPhone 14 Pro','iPhone 14 Pro Max','iPhone 15','iPhone 15 Plus','iPhone 15 Pro','iPhone 15 Pro Max',
  'iPhone 16e','iPhone 16','iPhone 16 Plus','iPhone 16 Pro','iPhone 16 Pro Max','iPhone 17','iPhone Air','iPhone 17 Pro','iPhone 17 Pro Max'];
const MKEY = m => m.toLowerCase().replace(/\s+/g, '');
const MODEL_KEYS = MODELS.map(MKEY);
const COLORS = ['Black','White','Blue','Pink','Purple','Green','Red','Yellow','Midnight','Starlight','Graphite','Gold','Silver','Sierra Blue','Alpine Green','Pacific Blue','Space Gray','Deep Purple','Space Black','Natural Titanium','Blue Titanium','White Titanium','Black Titanium','Desert Titanium','Teal','Ultramarine','Cosmic Orange','Lavender','Mist Blue','Sage'];
const REGIONS = ['TH/A','ZP/A','CH/A','LL/A','B/A','J/A','KH/A','ZA/A','X/A','D/A'];
const STORAGES = ['64GB','128GB','256GB','512GB','1TB'];
const NORMAL_REMARK = '• ปุ่ม ปกติ • ลำโพง ปกติ • FaceID ปกติ • กล้อง ปกติ';

/* ================= state ================= */
const S = { pick: null, model: 'all', log: [], touch: '', book: 'all', q: '', tab: 'stock', unlockF: 'all', foundF: 'all', check: false, pending: 0, tabs: {}, lastSync: null, error: null, ready: false };
let token = null, tokenExp = 0, tokenClient = null;
for (const k of Object.keys(BOOKS)) S.tabs[k] = [];
const LS = 'renting-checklist-books';
function loadCustomBooks() { try { for (const b of JSON.parse(localStorage.getItem(LS) || '[]')) if (b && b.id && b.key && !BOOKS[b.key]) { BOOKS[b.key] = { id: b.id, label: b.label || b.id.slice(0, 8), custom: true }; S.tabs[b.key] = []; } } catch (e) {} }
function saveCustomBooks() { try { localStorage.setItem(LS, JSON.stringify(Object.entries(BOOKS).filter(([k, v]) => v.custom).map(([k, v]) => ({ key: k, id: v.id, label: v.label })))); } catch (e) {} }
if (!HUB) loadCustomBooks();
const $ = id => document.getElementById(id);

/* ================= helpers ================= */
const qt = t => "'" + String(t).replace(/'/g, "''") + "'";
function colL(i) { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
const isLocked = v => /lock/i.test(v || '') && !/unlock/i.test(v || '');
const isOpen = v => /unlock/i.test(v || '');
const hhmm = (d = new Date()) => d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
const stamp = () => { const d = new Date(); return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + ' ' + hhmm(d); };
function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  if (props) for (const k in props) {
    if (k === 'class') e.className = props[k];
    else if (k === 'text') e.textContent = props[k];
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), props[k]);
    else if (props[k] !== false && props[k] != null) e.setAttribute(k, props[k] === true ? '' : props[k]);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
}
/* A failed request: what went wrong, why and what to do. toast() stays for short notes. */
function fail(e, action) {
  if (e && e.title) return WorkHubUI.error(e, { app: 'CheckDesk', action });
  WorkHubUI.error({ code: e && e.code, message: errMsg(e) + (e && e.code && e.message ? ' (' + e.message + ')' : '') }, { app: 'CheckDesk', action });
}
/* Google shows its own error page in the popup and only tells us that the popup closed,
   so name the address to register instead of claiming the sign-in expired. */
function signInError(type) {
  const e = { code: 'needs_reauth', message: type + ' · origin ' + location.origin, level: 'warning' };
  if (type === 'popup_failed_to_open') return Object.assign(e, { title: 'เปิดหน้าต่างล็อกอิน Google ไม่ได้', cause: 'เบราว์เซอร์บล็อกหน้าต่าง Pop-up', fix: 'อนุญาต Pop-up ของ ' + location.origin + ' แล้วกดเข้าสู่ระบบอีกครั้ง' });
  if (type === 'access_denied') return Object.assign(e, { title: 'Google ไม่ได้ให้สิทธิ์', cause: 'กดยกเลิก หรือบัญชีนี้ยังไม่อยู่ในรายชื่อ Test users', fix: 'กดเข้าสู่ระบบแล้วเลือกอนุญาต ถ้ายังไม่ได้ ให้เพิ่มอีเมลนี้ใน Test users ของ Google Cloud' });
  return Object.assign(e, { title: 'ล็อกอิน Google ยังไม่เสร็จ', cause: 'หน้าต่างล็อกอินถูกปิดก่อนเสร็จ', fix: 'ถ้า Google แสดง origin_mismatch ให้เพิ่ม ' + location.origin + ' ใน Authorized JavaScript origins ของ OAuth Client ถ้าปิดหน้าต่างเอง ให้กดเข้าสู่ระบบอีกครั้ง' });
}
function toast(msg, type) {
  const t = el('div', { class: 'toast ' + (type || ''), text: msg });
  $('toasts').append(t);
  setTimeout(() => t.remove(), type === 'err' ? 7000 : 3200);
}
function logStart(text) { const e = { text, state: 'run', t: Date.now() }; S.log.unshift(e); S.log.length = Math.min(S.log.length, 30); renderLog(); return e; }
function logEnd(e, ok, extra) { if (ok && HUB) WorkHubUI.note('CheckDesk', e.text, extra); e.state = ok ? 'ok' : 'err'; e.t = Date.now(); e.extra = extra || ''; renderLog(); setTimeout(renderLog, 15500); }
function renderLog() {
  const b = $('logbox'); b.replaceChildren(); const now = Date.now();
  const vis = S.log.filter(e => e.state !== 'ok' || now - e.t < 15000).slice(0, 5);
  b.style.display = vis.length ? '' : 'none';
  for (const e of vis) b.append(el('div', { class: 'lg ' + e.state }, el('span', { class: 'ic' }, wic(e.state === 'run' ? 'wait' : e.state === 'ok' ? 'check' : 'close')), el('span', { text: e.text + (e.extra ? ' — ' + e.extra : '') })));
}
const keyOf = d => d.book + ':' + d.tab.sheetId + ':' + d.row0;
const wic = n => { const s = document.createElement('span'); s.style.display = 'contents'; s.innerHTML = WorkHubUI.icon ? WorkHubUI.icon(n) : ''; return s; };
const devLabel = d => (d.desc || 'เครื่อง') + (d.sn ? ' (' + d.sn + ')' : '');
function errMsg(e) {
  if (e && e.title) return e.title;
  const c = e && e.code;
  if (c === 'needs_reauth') return 'ต้องเข้าสู่ระบบ Google ใหม่ กดปุ่ม "เข้าสู่ระบบ Google" ด้านบน';
  if (c === 'forbidden') return 'บัญชี Google นี้ไม่มีสิทธิ์เข้าไฟล์นี้ หรือยังไม่ได้เปิด Google Sheets API';
  if (c === 'not_found') return 'ไม่พบไฟล์ ตรวจลิงก์หรือ ID อีกครั้ง';
  if (c === 'rate_limited') return 'เรียก Google ถี่เกินไป รอสักครู่แล้วลองใหม่';
  if (c === 'upstream_error') return 'Google ตอบกลับผิดพลาดชั่วคราว ถ้าเพิ่งสั่งบันทึก ให้เช็คในชีตก่อนกดซ้ำ';
  return (e && e.message) ? String(e.message).slice(0, 220) : 'เกิดข้อผิดพลาดที่ไม่ทราบสาเหตุ';
}
function unwrap(res) {
  let p = res && res.payload;
  if (p == null) {
    const t = ((res && res.content) || []).find(b => b.type === 'text');
    if (t) { try { p = JSON.parse(t.text); } catch (e) { p = t.text; } }
  }
  if (p && typeof p === 'object' && p.content && typeof p.content === 'object' && !Array.isArray(p.content)) p = p.content;
  return p;
}
/* ---- through RentDesk: the Hub holds the Google account, this page never sees a token ---- */
const hubSheets = (op, input) => HUB.call('/api/sheets/use/renting/' + op, input);
async function hubCall(tool, input) {
  const sheet = input.spreadsheetId;
  if (tool === 'get_spreadsheet') return hubSheets('get', { sheet, ranges: input.ranges || [], fields: (input.fields || []).join(',') });
  if (tool === 'get_values') return hubSheets('values', { sheet, range: input.range });
  if (tool === 'update_spreadsheet') return hubSheets('update', { sheet, requests: input.requests });
  throw new Error('unknown tool ' + tool);
}
/* Fill BOOKS from the Hub. Returns the problems of Sheets that cannot be used now. */
async function hubBooks() {
  const { slots } = await HUB.call('/api/sheets/app/renting');
  const on = slots.filter(s => s.connection), ok = on.filter(s => s.connection.state !== 'error');
  for (const k of Object.keys(BOOKS)) if (!ok.some(s => s.slot === k)) { delete BOOKS[k]; delete S.tabs[k]; }
  for (const s of ok) {
    if (BOOKS[s.slot] && BOOKS[s.slot].id !== s.connection.sheet) S.tabs[s.slot] = [];
    BOOKS[s.slot] = { id: s.connection.sheet, label: s.name.replace(/^สต็อก\s*/, ''), custom: s.extra, key: s.key, tab: s.connection.tab };
    S.tabs[s.slot] = S.tabs[s.slot] || [];
  }
  if (S.book !== 'all' && !BOOKS[S.book]) S.book = 'all';
  return on.filter(s => s.connection.state === 'error').map(s => s.name + ': ' + s.connection.problem);
}
async function hubStart() {
  let bad = [];
  try { bad = await hubBooks(); } catch (e) { S.error = errMsg(e); setSync(); return fail(e, 'เชื่อม RentDesk'); }
  if (bad.length) fail({ title: 'บางชีตยังใช้ไม่ได้', cause: bad.join(' · '), fix: 'แก้ในหน้าตั้งค่าของ RentDesk', message: bad.join('\n') });
  if (Object.keys(BOOKS).length) return loadAll();
  S.ready = false; S.error = 'ยังไม่ได้เชื่อมชีต'; setSync(); render();
  $('list').replaceChildren(el('div', { class: 'empty' }, el('p', { text: bad.length ? 'ชีตที่เชื่อมไว้ยังใช้ไม่ได้ แก้ได้ในหน้าตั้งค่าของ RentDesk' : 'เลือกบัญชีและชีตใน RentDesk ครั้งเดียว แล้วกลับมาใช้ได้เลย' }),
    el('button', { type: 'button', class: 'btn teal', text: 'เปิดหน้าตั้งค่าของ RentDesk', onclick: HUB.settings })));
}
/* ---- Google Sheets REST adapter (OAuth via Google Identity Services) ---- */
const API = 'https://sheets.googleapis.com/v4/spreadsheets/';
function getToken(interactive) {
  return new Promise((res, rej) => {
    if (token && Date.now() < tokenExp - 60000) return res(token);
    if (!tokenClient) return rej({ code: 'needs_reauth', message: 'ยังไม่ได้เข้าสู่ระบบ' });
    tokenClient.callback = r => {
      if (r.error) return rej(signInError(r.error));
      token = r.access_token; tokenExp = Date.now() + (r.expires_in || 3600) * 1000;
      try { localStorage.setItem('renting-signed-in', '1'); } catch (e) {}
      res(token);
    };
    tokenClient.error_callback = e => rej(signInError((e && e.type) || 'popup'));
    tokenClient.requestAccessToken({ prompt: interactive ? 'consent' : '' });
  });
}
async function api(url, opt, retried) {
  const t = await getToken(false);
  const r = await fetch(url, { method: (opt && opt.method) || 'GET', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: opt && opt.body ? JSON.stringify(opt.body) : undefined });
  if (r.status === 401 && !retried) { token = null; return api(url, opt, true); }
  if (!r.ok) {
    let m = ''; try { m = (await r.json()).error.message; } catch (e) {}
    const code = r.status === 401 ? 'needs_reauth' : r.status === 403 ? 'forbidden' : r.status === 404 ? 'not_found' : r.status === 429 ? 'rate_limited' : 'upstream_error';
    throw { code, message: m || ('HTTP ' + r.status) };
  }
  return r.json();
}
async function call(tool, input) {
  if (HUB) return hubCall(tool, input);
  const base = API + input.spreadsheetId;
  if (tool === 'get_spreadsheet') {
    const p = new URLSearchParams();
    (input.ranges || []).forEach(x => p.append('ranges', x));
    if (input.fields) p.set('fields', input.fields.join(','));
    return api(base + '?' + p.toString());
  }
  if (tool === 'get_values') return api(base + '/values/' + encodeURIComponent(input.range));
  if (tool === 'update_spreadsheet') return api(base + ':batchUpdate', { method: 'POST', body: { requests: input.requests } });
  throw new Error('unknown tool ' + tool);
}
function initAuth() {
  tokenClient = google.accounts.oauth2.initTokenClient({ client_id: CFG.clientId, scope: 'https://www.googleapis.com/auth/spreadsheets', callback: () => {} });
}

/* ================= price suggestion ================= */
const storageOf = s => { const m = /(\d+)\s?(GB|TB)\b/i.exec(s || ''); return m ? (m[1] + m[2]).toUpperCase() : ''; };
/* "iPhone 13 Pro 128GB" is a 13 Pro, not a 13: the longest model name found wins */
const priceModel = d => MODEL_KEYS.filter(k => MKEY(d.desc || '').includes(k)).sort((a, b) => b.length - a.length)[0] || MKEY(d.group || '');
const priceNums = v => (String(v || '').match(/\d[\d,]*(?:\.\d+)?/g) || []).map(x => Number(x.replace(/,/g, ''))).filter(n => n >= 100);
/* stock tabs only; the shop's own sheet first, then the others. 0 when nothing has a price. */
function topPrice(book, model, storage) {
  const want = MKEY(model || '');
  if (!want || !storage) return 0;
  for (const books of [[book], Object.keys(BOOKS)]) {
    const n = books.flatMap(b => S.tabs[b] || []).filter(t => t.cfg.add).flatMap(t => t.devices)
      .filter(d => priceModel(d) === want && storageOf(d.desc) === storage).flatMap(d => priceNums(d.price));
    if (n.length) return Math.max(...n);
  }
  return 0;
}

/* ================= sync chip ================= */
function setSync() {
  const s = $('sync'), t = $('sync-t');
  s.className = 'sync' + (S.pending ? ' saving' : (S.error ? ' err' : ''));
  if (S.pending) t.textContent = 'กำลังบันทึกลง Google Sheet… (' + S.pending + ')';
  else if (S.error) t.textContent = S.error;
  else if (S.lastSync) t.textContent = (HUB ? '' : 'เชื่อมแล้ว · ') + 'ข้อมูลล่าสุด ' + hhmm(S.lastSync);
  else t.textContent = 'กำลังเชื่อม Google Sheets…';
}

/* ================= parse ================= */
function parseTab(book, p, order, sd) {
  const d = sd && sd.data && sd.data[0];
  const rd = (d && d.rowData) || [], off = (d && d.startRow) || 0;
  const rows = [], fx = [];
  for (let i = 0; i < off; i++) { rows.push([]); fx.push([]); }
  for (const r of rd) {
    const v = r.values || [];
    rows.push(v.map(c => (c && c.formattedValue != null) ? String(c.formattedValue) : ''));
    fx.push(v.map(c => (c && c.userEnteredValue && c.userEnteredValue.formulaValue) || ''));
  }
  const cfg = TAB_CFG[p.title.trim().toLowerCase()] || { kind: 'other', label: p.title.trim(), ro: true };
  const tab = { book, title: p.title, sheetId: p.sheetId, hidden: !!p.hidden, colCount: (p.gridProperties && p.gridProperties.columnCount) || 26,
    order, cfg, merges: (sd && sd.merges) || [], hr: -1, cols: {}, headers: [], lastCol: 0, groups: [], devices: [], editable: !!(cfg.add || cfg.kind === 'chk'),
    rowCount: (p.gridProperties && p.gridProperties.rowCount) || 1000, used: -1 };
  for (const r of rows) for (let j = r.length - 1; j > tab.used; j--) if (String(r[j]).trim()) tab.used = j;
  if (cfg.kind === 'rules') { tab.rules = rows; return tab; }
  let hr = -1;
  for (let i = 0; i < Math.min(rows.length, 8); i++) if (rows[i].some(c => c.trim() === 'Items')) { hr = i; break; }
  if (hr < 0) return tab;
  tab.hr = hr; tab.headers = rows[hr];
  rows[hr].forEach((h, j) => { const k = HKEY[h.trim().toLowerCase()]; if (k && tab.cols[k] === undefined) tab.cols[k] = j; if (h.trim()) tab.lastCol = j; });
  const ic = tab.cols.items;
  if (ic === undefined) return tab;
  if (cfg.kind === 'other' && BOOKS[book].custom && tab.cols.sn !== undefined && tab.cols.desc !== undefined) { tab.cfg = { kind: 'x:' + p.title.trim(), label: p.title.trim(), add: true }; tab.editable = true; }
  const core = new Set(Object.values(tab.cols));
  let cur = null;
  const hdrRe = /^(.*?)\s*•\s*\d+\s*เครื่อง\s*$/;
  for (let i = hr + 1; i < rows.length; i++) {
    const r = rows[i], get = j => (j == null ? '' : String(r[j] || '').trim());
    const a = get(ic);
    const others = r.some((c, j) => j !== ic && String(c).trim() !== '');
    if (!a && !others) continue;
    const m = hdrRe.exec(a);
    if (!others && m) { cur = { model: m[1].trim(), headerRow0: i, isHeader: true, formula: fx[i][ic] || '', rows: [], lastRow0: i }; tab.groups.push(cur); continue; }
    if (!others && !/^\d+$/.test(a)) { cur = { model: a, headerRow0: i, isHeader: false, formula: '', rows: [], lastRow0: i, label: true }; tab.groups.push(cur); continue; }
    if (!cur) { cur = { model: '', headerRow0: -1, isHeader: false, formula: '', rows: [], lastRow0: -1 }; tab.groups.push(cur); }
    const desc = get(tab.cols.desc), sn = get(tab.cols.sn);
    if (!desc && !sn) { cur.rows.push({ row0: i, placeholder: true, num: a }); cur.lastRow0 = i; continue; }
    const extras = [];
    tab.headers.forEach((h, j) => { if (core.has(j) || !h.trim()) return; const v = get(j); if (v) extras.push([h.trim(), v]); });
    const foundRaw = get(tab.cols.found);
    const dev = { book, tab, row0: i, group: cur.model, num: a, desc, sn, battery: get(tab.cols.battery), price: get(tab.cols.price),
      remark: get(tab.cols.remark), unlock: get(tab.cols.unlock), keep: get(tab.cols.keep), note: get(tab.cols.note), status: get(tab.cols.status),
      sym: get(tab.cols.sym), detail: get(tab.cols.detail), sale: get(tab.cols.sale),
      origin: get(tab.cols.origin), foundRaw, found: foundRaw !== '', extras, raw: r };
    cur.rows.push({ row0: i, dev }); cur.lastRow0 = i; tab.devices.push(dev);
  }
  return tab;
}

async function fetchTabs(book, onlyTitle) {
  const id = BOOKS[book].id;
  const meta = await call('get_spreadsheet', { spreadsheetId: id, fields: ['sheets.properties'] });
  const props = (meta.sheets || []).map(s => s.properties);
  const only = onlyTitle || BOOKS[book].tab;
  const sel = only ? props.filter(p => [].concat(only).includes(p.title)) : props;
  if (!sel.length) throw new Error('ไม่พบแท็บ ' + only + ' ในไฟล์ ' + BOOKS[book].label);
  const data = await call('get_spreadsheet', { spreadsheetId: id, ranges: sel.map(p => qt(p.title) + '!A1:AA'),
    fields: ['sheets.properties.title', 'sheets.merges', 'sheets.data.startRow', 'sheets.data.rowData.values.formattedValue', 'sheets.data.rowData.values.userEnteredValue.formulaValue'] });
  const by = new Map((data.sheets || []).map(s => [s.properties.title, s]));
  return sel.map(p => parseTab(book, p, props.indexOf(p), by.get(p.title)));
}
async function loadBook(book) { S.tabs[book] = await fetchTabs(book); }
async function reloadTab(book, title) {
  const [t] = await fetchTabs(book, title);
  if (!t) throw new Error('ไม่พบแท็บ ' + title);
  const i = S.tabs[book].findIndex(x => x.title === title);
  if (i >= 0) S.tabs[book][i] = t; else S.tabs[book].push(t);
  return t;
}
async function loadAll() {
  try {
    await Promise.all(Object.keys(BOOKS).map(loadBook));
    S.lastSync = new Date(); S.error = null; S.ready = true;
  } catch (e) { S.error = errMsg(e); S.ready = S.ready; fail(e); }
  setSync(); render();
}

/* ================= write queue ================= */
let chain = Promise.resolve();
function enqueue(fn) {
  S.pending++; setSync();
  const p = chain.then(fn);
  chain = p.catch(() => {});
  return p.finally(() => { S.pending--; setSync(); });
}
const cell = { s: v => ({ userEnteredValue: { stringValue: String(v) } }), n: v => ({ userEnteredValue: { numberValue: v } }), e: () => ({}), f: v => ({ userEnteredValue: { formulaValue: v } }) };
function valCell(kind, raw) {
  raw = (raw == null ? '' : String(raw)).trim();
  if (raw === '') return cell.e();
  if (kind === 'battery') { const m = raw.match(/(\d+(?:\.\d+)?)/); if (m) { let n = parseFloat(m[1]); if (raw.includes('%') || n > 1) n = n / 100; return cell.n(Math.round(n * 10000) / 10000); } }
  if (kind === 'price') { const n = Number(raw.replace(/[,฿\s]/g, '')); if (!isNaN(n)) return cell.n(n); }
  return cell.s(raw);
}
const upd = (tab, row0, col, c) => ({ updateCells: { start: { sheetId: tab.sheetId, rowIndex: row0, columnIndex: col }, rows: [{ values: [c] }], fields: 'userEnteredValue' } });
function ensureCol(tab, key) {
  if (tab.cols[key] !== undefined) return { idx: tab.cols[key], req: [] };
  const idx = Math.max(tab.lastCol, tab.used == null ? -1 : tab.used) + 1, req = [];
  if (idx >= tab.colCount) { req.push({ appendDimension: { sheetId: tab.sheetId, dimension: 'COLUMNS', length: idx - tab.colCount + 1 } }); tab.colCount = idx + 1; }
  req.push(upd(tab, tab.hr, idx, cell.s(COL_NAME[key])));
  req.push({ copyPaste: { source: { sheetId: tab.sheetId, startRowIndex: tab.hr, endRowIndex: tab.hr + 1, startColumnIndex: idx - 1, endColumnIndex: idx },
    destination: { sheetId: tab.sheetId, startRowIndex: tab.hr, endRowIndex: tab.hr + 1, startColumnIndex: idx, endColumnIndex: idx + 1 }, pasteType: 'PASTE_FORMAT' } });
  if (key === 'note' || key === 'sym' || key === 'detail') req.push({ updateDimensionProperties: { range: { sheetId: tab.sheetId, dimension: 'COLUMNS', startIndex: idx, endIndex: idx + 1 }, properties: { pixelSize: 240 }, fields: 'pixelSize' } });
  tab.cols[key] = idx; tab.lastCol = idx;
  return { idx, req };
}
const batch = (book, requests) => call('update_spreadsheet', { spreadsheetId: BOOKS[book].id, requests });
const sameSn = (a, b) => a && b && a.toLowerCase() === b.toLowerCase();

/* make sure the row still holds the same device before touching it */
async function verifyRow(dev) {
  let tab = dev.tab;
  const key = dev.sn || dev.desc, col = dev.sn ? tab.cols.sn : tab.cols.desc;
  const r = await call('get_values', { spreadsheetId: BOOKS[dev.book].id, range: qt(tab.title) + '!' + colL(col) + (dev.row0 + 1) });
  const got = String((r && r.values && r.values[0] && r.values[0][0]) || '').trim();
  if (got.toLowerCase() === key.toLowerCase()) return { tab, dev };
  tab = await reloadTab(dev.book, tab.title);
  const nd = tab.devices.find(d => (dev.sn ? sameSn(d.sn, dev.sn) : d.desc === dev.desc));
  if (!nd) throw new Error('แถวของเครื่องนี้ถูกย้ายหรือถูกลบในชีต โหลดข้อมูลใหม่แล้ว ลองอีกครั้ง');
  render();
  return { tab, dev: nd };
}

/* ================= actions on existing rows ================= */
async function editDevice(dev0, ch) {
  const { tab, dev } = await verifyRow(dev0);
  const reqs = [];
  for (const k of Object.keys(ch)) {
    const e = ensureCol(tab, k);
    reqs.push(...e.req);
    let c;
    if (k === 'found') c = ch.found ? cell.s('✓ ' + stamp()) : cell.e();
    else c = valCell(k, ch[k]);
    reqs.push(upd(tab, dev.row0, e.idx, c));
  }
  await batch(dev.book, reqs);
  for (const k of Object.keys(ch)) {
    if (k === 'found') { dev.found = !!ch.found; dev.foundRaw = ch.found ? '✓' : ''; }
    else dev[k] = String(ch[k]).trim();
  }
  return dev;
}
function saveField(dev, ch, okMsg) {
  const prev = {}; for (const k in ch) prev[k] = dev[k === 'found' ? 'found' : k];
  const ident = Object.assign({}, dev); /* finds the row by its old SN and name */
  const act = 'found' in ch ? (ch.found ? 'ติ๊กว่าเจอเครื่อง' : 'ยกเลิกติ๊กเจอ') : ('note' in ch ? 'บันทึกโน้ต' : 'แก้ไขข้อมูล');
  const lg = logStart(act + ' · ' + devLabel(dev)); S.touch = keyOf(dev);
  for (const k in ch) { if (k === 'found') dev.found = ch.found; else dev[k] = ch[k]; }
  dev.busy = true; render();
  return enqueue(() => editDevice(ident, ch)).then(() => { S.lastSync = new Date(); S.error = null; logEnd(lg, true, 'บันทึกลง Google Sheet แล้ว'); return true; })
    .catch(e => { for (const k in prev) { if (k === 'found') dev.found = prev[k]; else dev[k] = prev[k]; } logEnd(lg, false, errMsg(e)); fail(e); return false; })
    .finally(() => { dev.busy = false; setSync(); render(); });
}
function toggleFound(dev, flash) { return saveField(dev, { found: !dev.found }, null).then(() => { if (flash) flashRow(dev); }); }

/* release MDM: update this row and every other locked copy of the same SN in the same sheet file */
function releaseMdm(dev) {
  const targets = [];
  for (const t of S.tabs[dev.book]) {
    if (!t.editable || t.cols.unlock === undefined) continue;
    for (const d of t.devices) if (d === dev || (sameSn(d.sn, dev.sn) && isLocked(d.unlock))) targets.push(d);
  }
  const prev = targets.map(d => d.unlock);
  const lg = logStart('ปลด MDM · ' + devLabel(dev) + (targets.length > 1 ? ' (+' + (targets.length - 1) + ' แถวที่ SN ซ้ำ)' : ''));
  S.touch = keyOf(dev);
  targets.forEach(d => { d.unlock = 'Unlocked'; d.busy = true; });
  render();
  enqueue(async () => {
    const reqs = [];
    for (const d of targets) {
      const v = await verifyRow(d);
      reqs.push(upd(v.tab, v.dev.row0, v.tab.cols.unlock, cell.s('Unlocked')));
      v.dev.unlock = 'Unlocked';
    }
    await batch(dev.book, reqs);
  }).then(() => { logEnd(lg, true, 'เขียน Unlocked ลง Google Sheet แล้ว ' + targets.length + ' แถว'); S.lastSync = new Date(); S.error = null; toast('ปลด MDM แล้ว อัปเดตใน Google Sheet ' + (targets.length > 1 ? targets.length + ' แถว' : '') + ' · ' + (dev.sn || dev.desc), 'ok'); })
    .catch(e => { targets.forEach((d, i) => { d.unlock = prev[i]; }); logEnd(lg, false, errMsg(e)); fail(e); })
    .finally(() => { targets.forEach(d => { d.busy = false; }); setSync(); render(); });
}

/* ================= add device ================= */
function unlockVals(book) {
  const c = { open: {}, locked: {} };
  for (const t of S.tabs[book] || []) for (const d of t.devices) { const v = d.unlock.trim(); if (!v) continue; if (isLocked(v)) c.locked[v] = (c.locked[v] || 0) + 1; else if (/^unlocked$/i.test(v)) c.open[v] = (c.open[v] || 0) + 1; }
  const top = o => Object.entries(o).sort((a, b) => b[1] - a[1]).map(x => x[0])[0];
  return { open: top(c.open) || 'Unlocked', locked: top(c.locked) || 'Locked' };
}
const rankOf = m => { const i = MODEL_KEYS.indexOf(MKEY(m)); return i < 0 ? null : i; };
function planAdd(tab, model) {
  const key = MKEY(model);
  const g = tab.groups.find(x => x.isHeader && MKEY(x.model) === key);
  if (g) {
    const ph = g.rows.find(r => r.placeholder);
    if (ph) return { mode: 'fill', g, row0: ph.row0, num: ph.num };
    return { mode: 'append', g };
  }
  const heads = tab.groups.filter(x => x.isHeader);
  if (!heads.length) return { mode: 'flat' };
  return { mode: 'newgroup', heads };
}
function planText(tab, model) {
  if (!tab || !model) return '';
  const p = planAdd(tab, model);
  const t = tab.title.trim();
  if (p.mode === 'fill') return 'จะลงแท็บ ' + t + ' › กลุ่ม ' + p.g.model + ' ใช้ช่องว่างที่เตรียมไว้ในกลุ่ม';
  if (p.mode === 'append') return 'จะลงแท็บ ' + t + ' › กลุ่ม ' + p.g.model + ' ต่อท้ายกลุ่ม (ตัวเลขจำนวนเครื่องของกลุ่มจะอัปเดตเอง)';
  if (p.mode === 'newgroup') return 'จะลงแท็บ ' + t + ' › สร้างกลุ่มใหม่ ' + model + ' แทรกตามลำดับรุ่น';
  return 'จะลงแท็บ ' + t + ' ต่อท้ายตาราง';
}
function maxNum(g) { let m = 0; for (const r of g.rows) { const n = parseInt(r.dev ? r.dev.num : r.num, 10); if (!isNaN(n) && n > m) m = n; } return m; }

async function addDevice(f) {
  let tab = await reloadTab(f.book, f.tabTitle);
  const reqs = [];
  const hasRemark = tab.cols.remark !== undefined;
  let remark = f.remark, note = f.note;
  if (!hasRemark) { remark = [f.remark, f.note].filter(Boolean).join(' | '); note = ''; }
  if (note && tab.cols.note === undefined) reqs.push(...ensureCol(tab, 'note').req);
  for (const k of ['sym', 'sale']) if (f[k] && tab.cols[k] === undefined) reqs.push(...ensureCol(tab, k).req);
  if (!hasRemark && remark && tab.cols.note === undefined) reqs.push(...ensureCol(tab, 'note').req);
  const W = tab.lastCol + 1;
  const mk = (num) => {
    const arr = Array.from({ length: W }, () => cell.e());
    const put = (k, c) => { const j = tab.cols[k]; if (j !== undefined) arr[j] = c; };
    put('items', num === '' || num == null ? cell.e() : cell.n(Number(num)));
    put('desc', valCell('', f.desc)); put('sn', valCell('', f.sn)); put('battery', valCell('battery', f.battery));
    put('price', valCell('price', f.price));
    if (hasRemark) { put('remark', valCell('', remark)); put('note', valCell('', note)); } else put('note', valCell('', remark));
    put('unlock', valCell('', f.unlock)); put('keep', valCell('', f.keep)); put('status', valCell('', f.status));
    put('sym', valCell('', f.sym)); put('sale', valCell('', f.sale));
    return arr;
  };
  const placed = placeRow(tab, f.model, mk);
  await batch(f.book, reqs.concat(placed.reqs));
  const nt = await reloadTab(f.book, f.tabTitle);
  const hit = nt.devices.find(d => sameSn(d.sn, f.sn) && d.desc.trim() === f.desc.trim()) || nt.devices.find(d => sameSn(d.sn, f.sn));
  if (!hit) throw new Error('สั่งเขียนแล้ว แต่อ่านกลับมาไม่เจอ SN ' + f.sn + ' ในแท็บ ' + nt.title.trim() + ' ตรวจแถวที่เพิ่งเพิ่มในชีต');
  return nt.title.trim() + ' › ' + placed.where + ' (แถว ' + (hit.row0 + 1) + ')';
}
/* Requests that make room for one device in its model group. mk(number) gives the cells of the new row. */
function placeRow(tab, model, mk) {
  const reqs = [], W = tab.lastCol + 1, sid = tab.sheetId;
  const rowRange = (r, w) => ({ sheetId: sid, startRowIndex: r, endRowIndex: r + 1, startColumnIndex: 0, endColumnIndex: w });
  const ic = tab.cols.items, L = colL(ic);
  const plan = planAdd(tab, model);
  let where = '', row0, num0 = null, inserted = null;
  const anyDev = tab.devices.length ? tab.devices[0].row0 : null;
  const srcDev = g => { const r = g ? g.rows.filter(x => x.dev).map(x => x.row0).pop() : undefined; return r != null ? r : anyDev; };
  const cpy = (src, dst, type) => src == null ? [] : [{ copyPaste: { source: rowRange(src, W), destination: rowRange(dst, W), pasteType: type } }];
  if (plan.mode === 'fill') {
    const num = plan.num || (maxNum(plan.g) + 1);
    reqs.push({ unmergeCells: { range: rowRange(plan.row0, W) } });
    reqs.push(...cpy(srcDev(plan.g), plan.row0, 'PASTE_FORMAT'));
    reqs.push({ updateCells: { start: { sheetId: sid, rowIndex: plan.row0, columnIndex: 0 }, rows: [{ values: mk(num) }], fields: 'userEnteredValue' } });
    where = plan.g.model + ' #' + num; row0 = plan.row0; num0 = num;
  } else if (plan.mode === 'append') {
    const g = plan.g, at = g.lastRow0 + 1, num = maxNum(g) + 1;
    reqs.push({ insertDimension: { range: { sheetId: sid, dimension: 'ROWS', startIndex: at, endIndex: at + 1 }, inheritFromBefore: true } });
    reqs.push(...cpy(srcDev(g), at, 'PASTE_NORMAL'));
    reqs.push({ unmergeCells: { range: rowRange(at, W) } });
    reqs.push({ updateCells: { start: { sheetId: sid, rowIndex: at, columnIndex: 0 }, rows: [{ values: mk(num) }], fields: 'userEnteredValue' } });
    const last1 = at + 1; let fm = g.formula; const m = fm && fm.match(/COUNTA\(\s*\$?([A-Z]+)\$?(\d+)\s*:\s*\$?([A-Z]+)\$?(\d+)\s*\)/);
    fm = m ? fm.replace(m[0], 'COUNTA(' + m[1] + m[2] + ':' + m[3] + last1 + ')')
           : '="' + g.model.replace(/"/g, '""') + ' • " & COUNTA(' + L + (g.headerRow0 + 2) + ':' + L + last1 + ') & " เครื่อง"';
    reqs.push(upd(tab, g.headerRow0, ic, cell.f(fm)));
    where = g.model + ' #' + num; row0 = at; num0 = num; inserted = { at, n: 1 };
  } else if (plan.mode === 'newgroup') {
    const r = rankOf(model);
    const heads = plan.heads;
    let next = null;
    if (r != null) next = heads.find(h => { const hr = rankOf(h.model); return hr != null && hr > r; }) || null;
    let at;
    if (next) { at = next.headerRow0; if (at > 0 && !tab.groups.some(x => x.lastRow0 === at - 1) && at - 1 > tab.hr) at = at - 1; }
    else at = heads[heads.length - 1].lastRow0 + 1;
    const prevHead = [...heads].reverse().find(h => h.headerRow0 < at) || heads[0];
    const adj = x => (x >= at ? x + 2 : x);
    reqs.push({ insertDimension: { range: { sheetId: sid, dimension: 'ROWS', startIndex: at, endIndex: at + 2 }, inheritFromBefore: at > 0 } });
    reqs.push({ copyPaste: { source: rowRange(adj(prevHead.headerRow0), W), destination: rowRange(at, W), pasteType: 'PASTE_NORMAL' } });
    { const s0 = srcDev(prevHead); reqs.push(...cpy(s0 == null ? null : adj(s0), at + 1, 'PASTE_NORMAL')); }
    reqs.push({ unmergeCells: { range: rowRange(at + 1, W) } });
    reqs.push({ updateCells: { start: { sheetId: sid, rowIndex: at, columnIndex: 0 }, rows: [{ values: Array.from({ length: W }, () => cell.e()) }], fields: 'userEnteredValue' } });
    reqs.push(upd(tab, at, ic, cell.f('="' + model.replace(/"/g, '""') + ' • " & COUNTA(' + L + (at + 2) + ':' + L + (at + 2) + ') & " เครื่อง"')));
    reqs.push({ updateCells: { start: { sheetId: sid, rowIndex: at + 1, columnIndex: 0 }, rows: [{ values: mk(1) }], fields: 'userEnteredValue' } });
    where = model + ' (กลุ่มใหม่) #1'; row0 = at + 1; num0 = 1; inserted = { at, n: 2 };
  } else {
    const heads = tab.groups; const lastG = heads[heads.length - 1];
    const lastRow = lastG ? lastG.lastRow0 : tab.hr; const at = lastRow + 1;
    const num = lastG ? maxNum(lastG) + 1 : 1;
    reqs.push({ insertDimension: { range: { sheetId: sid, dimension: 'ROWS', startIndex: at, endIndex: at + 1 }, inheritFromBefore: true } });
    reqs.push(...cpy(srcDev(lastG), at, 'PASTE_NORMAL'));
    reqs.push({ unmergeCells: { range: rowRange(at, W) } });
    reqs.push({ updateCells: { start: { sheetId: sid, rowIndex: at, columnIndex: 0 }, rows: [{ values: mk(num) }], fields: 'userEnteredValue' } });
    where = '#' + num; row0 = at; num0 = num; inserted = { at, n: 1 };
  }
  return { reqs, row0, where, num: num0, inserted };
}

/* ================= move between tabs and files ================= */
const MOVE_MAX = 30, ACROSS_MAX = 10;
const canMoveFrom = t => t.editable && t.cols.items !== undefined && t.cols.desc !== undefined;
const moveTargets = book => (S.tabs[book] || []).filter(t => t.cfg.add && t.hr >= 0 && t.cols.sn !== undefined && t.cols.desc !== undefined);
const headKey = h => { const k = String(h || '').trim().toLowerCase(); return HKEY[k] || k; };
function modelOf(d) {
  if (d.group && rankOf(d.group) != null) return d.group;
  const text = MKEY(d.desc);
  let best = '';
  for (const m of MODELS) if (text.includes(MKEY(m)) && m.length > best.length) best = m;
  return best || d.group || 'รุ่นอื่น';
}
/* What happens to every filled cell of a row: copied to the column with the same heading,
   or added to Remark/Note as text when the other tab has no such column. Nothing is dropped. */
function planCells(d, to) {
  const from = d.tab, dest = new Map(), copy = [], loose = [];
  to.headers.forEach((h, j) => { const k = headKey(h); if (k && !dest.has(k)) dest.set(k, j); });
  from.headers.forEach((h, j) => {
    const k = headKey(h), v = String((d.raw || [])[j] || '').trim();
    if (!k || k === 'items' || !v || from.cols[k] !== undefined && from.cols[k] !== j) return;
    if (dest.has(k)) copy.push([j, dest.get(k)]);
    else if (k === 'found' || k === 'note' || (k === 'sym' || k === 'sale' || k === 'detail') && tracksFaults(to)) copy.push([j, k]); /* columns this program adds itself */
    else loose.push([h.trim(), v]);
  });
  return { copy, loose, into: to.cols.remark !== undefined ? 'remark' : 'note' };
}
const listedIn = (book, sn) => moveTargets(book).find(t => t.devices.some(d => sameSn(d.sn, sn)));
function moveProblem(d, to) {
  if (d.tab === to) return 'อยู่ในแท็บนี้แล้ว';
  if (to.book !== d.book) {
    if (!d.sn) return 'ไม่มี SN จึงย้ายข้ามไฟล์ไม่ได้';
    const there = listedIn(to.book, d.sn);
    if (there) return 'ไฟล์ ' + BOOKS[to.book].label + ' มี SN นี้แล้วในแท็บ ' + there.title.trim();
    return '';
  }
  if (d.sn && to.devices.some(x => sameSn(x.sn, d.sn))) return 'มี SN นี้ในแท็บปลายทางแล้ว';
  if (!d.sn && (!d.desc || d.tab.devices.filter(x => !x.sn && x.desc === d.desc).length > 1)) return 'ไม่มี SN จึงแยกจากแถวอื่นไม่ได้';
  return '';
}
const sameDevice = (sn, desc) => d => (sn ? sameSn(d.sn, sn) : !d.sn && d.desc === desc);
function onlyHit(tab, sn, desc) {
  const hits = tab.devices.filter(sameDevice(sn, desc));
  if (!hits.length) throw new Error('ไม่พบเครื่องนี้ในแท็บ ' + tab.title.trim() + ' แล้ว อาจมีคนย้ายหรือลบไป');
  if (hits.length > 1) throw new Error('มี SN นี้ซ้ำ ' + hits.length + ' แถวในแท็บ ' + tab.title.trim() + ' แก้แถวซ้ำในชีตก่อน');
  return hits[0];
}
/* Requests that take one device row out of its tab. `at` maps a row number to where it is after earlier requests. */
function removeReqs(tab, d, at = x => x) {
  const reqs = [], g = tab.groups.find(x => x.rows.some(r => r.row0 === d.row0));
  if (g && g.isHeader && g.rows.length === 1) {
    /* The group's count formula points at this row; deleting it would turn the formula into #REF!. Empty the row instead. */
    reqs.push({ updateCells: { range: { sheetId: tab.sheetId, startRowIndex: at(d.row0), endRowIndex: at(d.row0) + 1, startColumnIndex: 0, endColumnIndex: tab.colCount }, fields: 'userEnteredValue' } });
  } else {
    /* later rows of the group: 1 2 4 5 becomes 1 2 3 4 */
    const after = g ? g.rows.filter(r => r.row0 > d.row0) : [], num = r => parseInt(r.dev ? r.dev.num : r.num, 10);
    const n0 = parseInt(d.num, 10);
    if (after.length && after.every((r, i) => num(r) === n0 + i + 1)) after.forEach((r, i) => reqs.push(upd(tab, at(r.row0), tab.cols.items, cell.n(n0 + i))));
    reqs.push({ deleteDimension: { range: { sheetId: tab.sheetId, dimension: 'ROWS', startIndex: at(d.row0), endIndex: at(d.row0) + 1 } } });
  }
  return reqs;
}
const rowAt = (t, r, c) => ({ sheetId: t.sheetId, startRowIndex: r, endRowIndex: r + 1, startColumnIndex: c, endColumnIndex: c + 1 });
/* Make room in the target tab for a device coming from `d`. */
function planArrival(d, to, restore) {
  const model = restore ? restore.model : modelOf(d), cells = planCells(d, to), reqs = [];
  for (const c of cells.copy) if (typeof c[1] === 'string') { const e = ensureCol(to, c[1]); reqs.push(...e.req); c[1] = e.idx; }
  if (cells.loose.length && to.cols[cells.into] === undefined) reqs.push(...ensureCol(to, 'note').req);
  const W = to.lastCol + 1, ic = to.cols.items;
  const placed = placeRow(to, model, num => Array.from({ length: W }, (_, j) => (j === ic ? cell.n(Number(num)) : cell.e())));
  reqs.push(...placed.reqs);
  const undo = { loose: cells.loose, into: cells.into, text: d[cells.into] || '', model: d.group || model };
  const extra = new Map(); /* column -> value this move writes besides the copied ones */
  if (cells.loose.length) extra.set(to.cols[cells.into], cell.s([undo.text, ...cells.loose.map(x => x.join(': '))].filter(Boolean).join(' | ')));
  if (restore && restore.loose.length) {
    for (const [h, v] of restore.loose) {
      const k = headKey(h), j = to.headers.findIndex(x => headKey(x) === k);
      if (j < 0) throw new Error('ไม่พบคอลัมน์ ' + h + ' ในแท็บ ' + to.title.trim() + ' จึงย้ายกลับให้ครบไม่ได้');
      extra.set(j, valCell(k, v));
    }
    /* Take back only the text this program added: if someone edited it since, keep their edit. */
    const added = [restore.text, ...restore.loose.map(x => x.join(': '))].filter(Boolean).join(' | ');
    if (to.cols[restore.into] !== undefined && d[restore.into] === added) extra.set(to.cols[restore.into], restore.text ? cell.s(restore.text) : cell.e());
  }
  return { reqs, cells, placed, undo, extra, W };
}
/* One batchUpdate per device. Google applies all of it or none of it, so a device cannot be left in both tabs or in neither. */
async function moveDevice(book, sn, desc, fromTitle, toTitle, restore) {
  const [from, to] = await reloadTabs(book, [fromTitle, toTitle]);
  const d = onlyHit(from, sn, desc), problem = moveProblem(d, to);
  if (problem) throw new Error(problem);
  const a = planArrival(d, to, restore), reqs = a.reqs, row = a.placed.row0;
  /* copied inside Google, so numbers stay numbers, long text is not cut and the row's colours go with it */
  for (const [i, j] of a.cells.copy) for (const pasteType of ['PASTE_VALUES', 'PASTE_FORMAT']) reqs.push({ copyPaste: { source: rowAt(from, d.row0, i), destination: rowAt(to, row, j), pasteType } });
  for (const [j, c] of a.extra) reqs.push(upd(to, row, j, c));
  reqs.push(...removeReqs(from, d));
  await batch(book, reqs);
  return { undo: a.undo, where: a.placed.where, desc: d.desc };
}
/* The heading above a device no longer names its model: move the row under the right one. */
async function regroupDevice(book, sn, desc, title, model) {
  const [tab] = await reloadTabs(book, [title]);
  const d = onlyHit(tab, sn, desc), placed = placeRow(tab, model, num => Array.from({ length: tab.lastCol + 1 }, (_, j) => (j === tab.cols.items ? cell.n(Number(num)) : cell.e())));
  const ins = placed.inserted, at = r => (ins && r >= ins.at ? r + ins.n : r), W = tab.lastCol + 1;
  const whole = r => ({ sheetId: tab.sheetId, startRowIndex: r, endRowIndex: r + 1, startColumnIndex: 0, endColumnIndex: W });
  const reqs = placed.reqs.concat({ copyPaste: { source: whole(at(d.row0)), destination: whole(placed.row0), pasteType: 'PASTE_NORMAL' } });
  if (placed.num != null) reqs.push(upd(tab, placed.row0, tab.cols.items, cell.n(Number(placed.num))));
  reqs.push(...removeReqs(tab, d, at));
  await batch(book, reqs);
  await reloadTab(book, title);
  return placed.where;
}
async function reloadTabs(book, titles) {
  const got = await fetchTabs(book, titles);
  for (const t of got) { const i = S.tabs[book].findIndex(x => x.title === t.title); if (i >= 0) S.tabs[book][i] = t; else S.tabs[book].push(t); }
  return titles.map(n => { const t = got.find(x => x.title === n); if (!t) throw new Error('ไม่พบแท็บ ' + n); return t; });
}

/* ---- to another file ----
   Two files cannot change in one request. So: write the new row, read it back, only then remove the old one.
   Each step is written down first, so an interrupted move can be finished or cancelled. A row is only ever
   removed while the other copy has just been seen. */
const JOURNAL = 'renting-move-journal';
const readJournal = () => { try { return JSON.parse(localStorage.getItem(JOURNAL)) || []; } catch (e) { return []; } };
const writeJournal = list => localStorage.setItem(JOURNAL, JSON.stringify(list));
const journalPut = rec => writeJournal([rec, ...readJournal().filter(x => x.id !== rec.id)]);
const journalDrop = id => writeJournal(readJournal().filter(x => x.id !== id));
const bookOf = sheet => Object.keys(BOOKS).find(k => BOOKS[k].id === sheet);
const newId = () => Date.now() + '-' + Math.random().toString(36).slice(2, 7);
/* what a row says, without its running number: used to see that nobody changed it meanwhile */
const rowSays = d => d.tab.headers.map((h, j) => (j === d.tab.cols.items || !h.trim() ? '' : String(d.raw[j] || '').trim()));
const FMT = ['numberFormat', 'backgroundColor', 'backgroundColorStyle', 'textFormat'];
const CELL_FIELDS = ['userEnteredValue', ...FMT.map(k => 'userEnteredFormat.' + k), 'note'].join(',');

async function readRow(book, tab, row0) {
  const r = await call('get_spreadsheet', { spreadsheetId: BOOKS[book].id, ranges: [qt(tab.title) + '!A' + (row0 + 1) + ':' + colL(tab.lastCol) + (row0 + 1)],
    fields: ['userEnteredValue', 'effectiveValue', 'formattedValue', 'userEnteredFormat', 'note'].map(k => 'sheets.data.rowData.values.' + k) });
  const data = r && r.sheets && r.sheets[0] && r.sheets[0].data && r.sheets[0].data[0];
  const values = data && data.rowData && data.rowData[0] && data.rowData[0].values;
  if (!values) throw new Error('อ่านแถวต้นทางไม่ได้');
  return values;
}
/* A formula points at cells of its own file: take over its result, not the formula. */
function carried(c) {
  const out = { userEnteredValue: {}, userEnteredFormat: {}, note: (c && c.note) || '' };
  if (!c) return out;
  const typed = c.userEnteredValue || {};
  const v = typed.formulaValue != null ? (c.effectiveValue || {}) : typed;
  out.userEnteredValue = v.errorValue ? { stringValue: c.formattedValue || '' } : v;
  for (const k of FMT) if (c.userEnteredFormat && c.userEnteredFormat[k] !== undefined) out.userEnteredFormat[k] = c.userEnteredFormat[k];
  return out;
}
async function moveAcross(m) {
  const [from] = await reloadTabs(m.book, [m.from]);
  const [to] = await reloadTabs(m.toBook, [m.to]);
  const d = onlyHit(from, m.sn, m.desc), problem = moveProblem(d, to);
  if (problem) throw new Error(problem);
  const source = await readRow(m.book, from, d.row0);
  const a = planArrival(d, to, m.restore), row = a.placed.row0, ic = to.cols.items;
  const back = new Map(a.cells.copy.map(([i, j]) => [j, i]));
  const sameHead = new Map(); /* an empty cell still brings its colours and number style */
  from.headers.forEach((h, i) => { const k = headKey(h); if (k && !sameHead.has(k)) sameHead.set(k, i); });
  const look = carried(source[from.cols.desc]).userEnteredFormat; /* columns only the target has look like the rest of the row */
  const values = Array.from({ length: a.W }, (_, j) => {
    if (j === ic) return Object.assign(carried(source[from.cols.items]), { userEnteredValue: { numberValue: Number(a.placed.num) } });
    const i = back.has(j) ? back.get(j) : sameHead.get(headKey(to.headers[j]));
    const c = i === undefined ? { userEnteredValue: {}, userEnteredFormat: look, note: '' } : carried(source[i]);
    if (a.extra.has(j)) c.userEnteredValue = a.extra.get(j).userEnteredValue || {};
    return c;
  });
  const reqs = a.reqs.concat({ updateCells: { start: { sheetId: to.sheetId, rowIndex: row, columnIndex: 0 }, rows: [{ values }], fields: CELL_FIELDS } });
  const rec = { id: newId(), t: Date.now(), moveId: m.id || null, sheet: BOOKS[m.book].id, label: BOOKS[m.book].label, from: m.from,
    toSheet: BOOKS[m.toBook].id, toLabel: BOOKS[m.toBook].label, to: m.to, sn: d.sn, desc: d.desc, says: rowSays(d), undo: a.undo };
  journalPut(rec); /* throws when this browser cannot remember it: nothing has been written yet */
  try { await batch(m.toBook, reqs); }
  catch (e) { if (['needs_reauth', 'forbidden', 'rate_limited', 'not_found', 'read_only'].includes(e && e.code)) journalDrop(rec.id); throw e; }
  const [now] = await reloadTabs(m.toBook, [m.to]);
  const hit = now.devices.find(x => sameSn(x.sn, d.sn));
  const missing = !hit || a.cells.copy.some(([i, j]) => String(d.raw[i] || '').trim() && !String(hit.raw[j] || '').trim());
  if (missing) throw new Error('เขียนลงไฟล์ ' + rec.toLabel + ' แล้ว แต่อ่านกลับมาไม่ครบ จึงยังไม่ลบต้นทาง');
  await removeSource(rec);
  journalDrop(rec.id);
  return { undo: a.undo, where: a.placed.where, desc: d.desc };
}
async function removeSource(rec) {
  const book = bookOf(rec.sheet);
  const [from] = await reloadTabs(book, [rec.from]);
  const d = onlyHit(from, rec.sn, '');
  if (JSON.stringify(rowSays(d)) !== JSON.stringify(rec.says)) throw new Error('แถวต้นทางถูกแก้ระหว่างย้าย จึงยังไม่ลบ ตรวจทั้งสองไฟล์ก่อน');
  await batch(book, removeReqs(from, d));
  await reloadTabs(book, [rec.from]);
}

const MOVES = 'renting-moves';
const readMoves = () => { try { return JSON.parse(localStorage.getItem(MOVES)) || []; } catch (e) { return []; } };
function saveMoves(list) { try { localStorage.setItem(MOVES, JSON.stringify(list.slice(0, 100))); } catch (e) {} }
/* History of finished moves. A move back marks the old entry instead of adding one. */
function remember(rec, oldId) {
  const list = readMoves();
  if (oldId) { const old = list.find(x => x.id === oldId); if (old) old.undone = rec.t; } else list.unshift(rec);
  saveMoves(list);
}
const across = m => !!m.toBook && m.toBook !== m.book;
/* items: [{book, sn, desc, from, to, toBook?, restore?, id?}] */
async function runMoves(items) {
  const lg = logStart((items[0].restore ? 'ย้ายกลับ ' : 'ย้าย ') + items.length + ' เครื่อง → ' + (across(items[0]) ? BOOKS[items[0].toBook].label + ' ' : '') + items[0].to.trim());
  const done = [], bad = [], touched = new Map();
  /* the whole target file, so a serial already listed there is noticed */
  for (const b of new Set(items.filter(across).map(m => m.toBook))) await loadBook(b);
  for (const m of items) {
    const toBook = m.toBook || m.book;
    try {
      const r = across(m) ? await moveAcross(m) : await moveDevice(m.book, m.sn, m.desc, m.from, m.to, m.restore);
      const rec = { id: newId(), t: Date.now(), sheet: BOOKS[m.book].id, label: BOOKS[m.book].label, sn: m.sn, desc: r.desc, from: m.from, to: m.to, undo: r.undo };
      if (across(m)) Object.assign(rec, { toSheet: BOOKS[toBook].id, toLabel: BOOKS[toBook].label });
      remember(rec, m.id); done.push(rec);
    } catch (e) {
      bad.push([m, e]);
      /* these stop every later one too */
      if (['needs_reauth', 'forbidden', 'rate_limited', 'unsure', 'upstream_error'].includes(e && e.code)) { items.slice(items.indexOf(m) + 1).forEach(x => bad.push([x, new Error('ยังไม่ได้ย้าย')])); break; }
    }
    touched.set(m.book + '\n' + m.from, [m.book, m.from]); touched.set(toBook + '\n' + m.to, [toBook, m.to]);
  }
  for (const b of new Set([...touched.values()].map(x => x[0]))) {
    const names = [...new Set([...touched.values()].filter(x => x[0] === b).map(x => x[1]))];
    if (names.length) await reloadTabs(b, names).catch(e => { S.error = errMsg(e); });
  }
  const lost = done.filter(r => { const b = bookOf(r.toSheet || r.sheet), t = b && S.tabs[b].find(x => x.title === r.to); return r.sn && t && !t.devices.some(d => sameSn(d.sn, r.sn)); });
  logEnd(lg, !bad.length && !lost.length, 'สำเร็จ ' + done.length + (bad.length ? ' ไม่สำเร็จ ' + bad.length : ''));
  if (lost.length) fail({ title: 'ย้ายแล้ว แต่อ่านกลับมาไม่พบ', cause: lost.map(r => r.sn).join(', '), fix: 'เปิดแท็บ ' + items[0].to.trim() + ' ในชีตเพื่อตรวจก่อนย้ายซ้ำ' }, 'ย้ายเครื่อง');
  if (bad.length) {
    const first = bad[0][1];
    fail({ title: 'ย้ายไม่สำเร็จ ' + bad.length + ' เครื่อง', cause: bad.slice(0, 5).map(([m, e]) => (m.sn || m.desc) + ': ' + (e.cause || errMsg(e))).join(' · ') + (bad.length > 5 ? ' …' : ''),
      fix: first.fix || (readJournal().length ? 'ดูกรอบ “ย้ายค้างอยู่” ด้านบนรายการ แล้วเลือกทำต่อหรือยกเลิก' : first.code ? 'ตรวจแท็บทั้งสองในชีตก่อน แล้วลองใหม่' : 'เครื่องเหล่านี้ยังอยู่แท็บเดิม แก้ตามสาเหตุแล้วลองใหม่'), message: bad.map(([m, e]) => (m.sn || m.desc) + ' ' + ((e && e.message) || e)).join('\n') }, 'ย้ายเครื่อง');
  }
  return done;
}
/* finish (or cancel) a cross-file move that stopped half way */
async function settle(rec, cancel) {
  const book = bookOf(rec.sheet), toBook = bookOf(rec.toSheet);
  if (!book || !toBook) throw new Error('เชื่อมทั้งสองไฟล์ใน RentDesk ก่อน');
  const [from] = await reloadTabs(book, [rec.from]);
  const [to] = await reloadTabs(toBook, [rec.to]);
  const here = from.devices.filter(sameDevice(rec.sn, '')), there = to.devices.filter(sameDevice(rec.sn, ''));
  if (!here.length && !there.length) throw new Error('ไม่พบ SN ' + rec.sn + ' ในทั้งสองแท็บ ตรวจในชีตก่อน');
  let note;
  if (cancel) {
    if (!here.length) throw new Error('ต้นทางไม่มีเครื่องนี้แล้ว จึงไม่ลบที่ปลายทาง กด “ย้ายต่อให้เสร็จ”');
    if (there.length) { const d = onlyHit(to, rec.sn, ''); await batch(toBook, removeReqs(to, d)); await reloadTabs(toBook, [rec.to]); }
    note = 'ยกเลิกแล้ว เครื่องอยู่ที่ ' + rec.label + ' เหมือนเดิม';
  } else {
    if (!there.length) { journalDrop(rec.id); return 'ยังไม่ได้เขียนลง ' + rec.toLabel + ' เครื่องอยู่ที่เดิม ย้ายใหม่ได้'; }
    if (here.length) await removeSource(rec);
    remember({ id: newId(), t: Date.now(), sheet: rec.sheet, label: rec.label, sn: rec.sn, desc: rec.desc, from: rec.from, to: rec.to, undo: rec.undo, toSheet: rec.toSheet, toLabel: rec.toLabel }, rec.moveId);
    note = 'ย้ายไป ' + rec.toLabel + ' เสร็จแล้ว';
  }
  journalDrop(rec.id);
  return note;
}
function pendingBox() {
  const list = readJournal();
  if (!list.length) return null;
  const box = el('div', { class: 'stuck' }, el('b', { text: 'ย้ายข้ามไฟล์ค้างอยู่ ' + list.length + ' เครื่อง' }), el('p', { text: 'การย้ายหยุดกลางคัน เครื่องอาจอยู่ทั้งสองไฟล์ เลือกว่าจะทำต่อหรือยกเลิก' }));
  for (const rec of list) {
    const run = cancel => e => { e.target.disabled = true; enqueue(() => settle(rec, cancel)).then(note => { toast(note, 'ok'); }).catch(x => fail(x, 'ย้ายเครื่อง')).finally(() => { setSync(); render(); }); };
    box.append(el('div', { class: 'mv' }, el('b', { text: rec.desc || rec.sn }), el('span', { text: rec.sn + ' · ' + rec.label + ' ไป ' + rec.toLabel }),
      el('span', { class: 'acts' }, el('button', { type: 'button', class: 'btn teal', text: 'ย้ายต่อให้เสร็จ', onclick: run(false) }), el('button', { type: 'button', class: 'btn', text: 'ยกเลิกการย้าย', onclick: run(true) }))));
  }
  return box;
}
function undoMoves(list) {
  const items = [];
  for (const r of list) {
    const book = bookOf(r.sheet), toBook = r.toSheet ? bookOf(r.toSheet) : book;
    if (!book || !toBook) { fail({ title: 'ย้ายกลับไม่ได้', cause: 'ชีตนี้ไม่ได้เชื่อมอยู่', fix: 'เชื่อมชีต ' + (book ? r.toLabel : r.label) + ' ใน RentDesk ก่อน' }); return; }
    items.push({ book: toBook, toBook: book, sn: r.sn, desc: r.desc, from: r.to, to: r.from, restore: r.undo, id: r.id });
  }
  return enqueue(() => runMoves(items)).then(done => { if (done.length) toast('ย้ายกลับแล้ว ' + done.length + ' เครื่อง', 'ok'); render(); });
}
function undoBar(done) {
  document.querySelectorAll('.undo').forEach(x => x.remove());
  const t = el('div', { class: 'toast ok undo' }, el('span', { text: 'ย้ายแล้ว ' + done.length + ' เครื่อง ไป ' + (done[0].toLabel ? done[0].toLabel + ' ' : '') + done[0].to.trim() }),
    el('button', { type: 'button', text: 'เลิกทำ', onclick: () => { t.remove(); undoMoves(done); } }));
  $('toasts').append(t); setTimeout(() => t.remove(), 20000);
}
function openMove(devs) {
  const book = devs[0].book;
  if (devs.some(d => d.book !== book)) return toast('เลือกเครื่องจากไฟล์เดียวกันก่อนย้าย', 'err');
  if (devs.length > MOVE_MAX) return toast('ย้ายได้ครั้งละไม่เกิน ' + MOVE_MAX + ' เครื่อง', 'err');
  const order = [book, ...Object.keys(BOOKS).filter(b => b !== book)];
  const targets = order.flatMap(b => moveTargets(b)).filter(t => devs.some(d => d.tab !== t));
  if (!targets.length) return toast('ไม่มีแท็บปลายทางที่ย้ายไปได้', 'err');
  const body = el('div', { class: 'mbody' });
  const sel = el('select', { id: 'mv-to' }, el('option', { value: '', text: 'เลือกปลายทาง' }), ...order.map(b => el('optgroup', { label: BOOKS[b].label + (b === book ? ' (ไฟล์เดิม)' : ' (ข้ามไฟล์)') },
    ...targets.filter(t => t.book === b).map(t => el('option', { value: String(targets.indexOf(t)), text: t.cfg.label + ' (' + t.title.trim() + ')' })))));
  const list = el('div', { class: 'mvlist full' }), info = el('div', { class: 'plan full' }), warn = el('div', { class: 'warnbox full' });
  const sure = el('input', { type: 'checkbox', id: 'mv-sure' }), sureRow = el('label', { class: 'inl full' }, sure, 'ตรวจแล้ว ต้องการย้ายข้ามไฟล์');
  body.append(fld('ย้ายไปที่', sel, true), list, info, warn, sureRow);
  const ok = el('button', { type: 'button', class: 'btn teal', disabled: true, text: 'ย้าย' });
  let ready = [];
  const target = () => (sel.value === '' ? null : targets[Number(sel.value)]);
  function refresh() {
    const to = target(), cross = !!to && to.book !== book;
    ready = to ? devs.filter(d => !moveProblem(d, to)) : [];
    list.replaceChildren(...devs.map(d => {
      const p = to ? moveProblem(d, to) : '', loose = to && !p ? planCells(d, to) : null;
      return el('div', { class: 'mv' + (p ? ' no' : '') }, el('b', { text: d.desc || d.sn }), el('span', { text: (d.sn || 'ไม่มี SN') + ' · จาก ' + d.tab.cfg.label }),
        p ? el('em', { text: 'ข้าม: ' + p }) : loose && loose.loose.length ? el('em', { text: 'ปลายทางไม่มีช่อง ' + loose.loose.map(x => x[0]).join(', ') + ' จะเก็บต่อท้าย ' + COL_NAME[loose.into] }) : null);
    }));
    info.style.display = to ? '' : 'none';
    if (to) info.textContent = ready.length ? 'ย้าย ' + ready.length + ' เครื่องไปต่อท้ายกลุ่มรุ่นในแท็บ ' + to.title.trim() + ' ของ ' + BOOKS[to.book].label + ' แล้วเอาออกจากที่เดิม เลิกทำได้จากประวัติการย้าย' : 'ไม่มีเครื่องที่ย้ายได้';
    warn.style.display = sureRow.style.display = cross && ready.length ? '' : 'none';
    if (cross) warn.textContent = 'ย้ายข้ามฝั่ง จาก ' + BOOKS[book].label + ' ไป ' + BOOKS[to.book].label + ' ระบบจะเขียนที่ใหม่ อ่านกลับมาตรวจ แล้วจึงลบที่เดิม อย่าปิดหน้านี้จนเสร็จ';
    const tooMany = cross && ready.length > ACROSS_MAX;
    if (tooMany) info.textContent = 'ย้ายข้ามไฟล์ได้ครั้งละไม่เกิน ' + ACROSS_MAX + ' เครื่อง';
    ok.disabled = !ready.length || tooMany || (cross && !sure.checked); ok.textContent = ready.length ? 'ย้าย ' + ready.length + ' เครื่อง' : 'ย้าย';
  }
  sel.addEventListener('change', () => { sure.checked = false; refresh(); }); sure.addEventListener('change', refresh); refresh();
  openModal('ย้ายเครื่อง', 'จากไฟล์ ' + BOOKS[book].label, body, close => {
    ok.addEventListener('click', () => {
      const to = target();
      const items = ready.map(d => ({ book, toBook: to.book, sn: d.sn, desc: d.desc, from: d.tab.title, to: to.title }));
      close(); ready.forEach(d => { d.busy = true; }); S.pick = null; render();
      enqueue(() => runMoves(items)).then(done => { S.lastSync = new Date(); if (done.length) undoBar(done); }).catch(e => fail(e, 'ย้ายเครื่อง')).finally(() => { setSync(); render(); });
    });
    return el('div', { class: 'mfoot' }, el('button', { type: 'button', class: 'btn', text: 'ยกเลิก', onclick: close }), ok);
  });
  sel.focus();
}
function openMoveHistory() {
  const body = el('div', { class: 'mbody' }), list = readMoves();
  if (!list.length) body.append(el('div', { class: 'full', text: 'ยังไม่มีการย้าย' }));
  const when = t => { const d = new Date(t), p = n => String(n).padStart(2, '0'); return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + (d.getFullYear() + 543) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); };
  openModal('ประวัติการย้าย', 'เก็บ 100 รายการล่าสุดในเครื่องนี้ ย้ายกลับแล้วเครื่องจะไปต่อท้ายกลุ่มรุ่นเดิม', body, close => {
    for (const r of list) body.append(el('div', { class: 'mv full' }, el('b', { text: r.desc || r.sn }), el('span', { text: (r.sn || 'ไม่มี SN') + ' · ' + r.label + ' ' + r.from.trim() + ' ไป ' + (r.toLabel ? r.toLabel + ' ' : '') + r.to.trim() + ' · ' + when(r.t) }),
      r.undone ? el('em', { text: 'ย้ายกลับแล้ว ' + when(r.undone) }) : el('button', { type: 'button', class: 'btn', text: 'ย้ายกลับ', onclick: () => { close(); undoMoves([r]); } })));
    return el('div', { class: 'mfoot' }, el('button', { type: 'button', class: 'btn', text: 'ปิด', onclick: close }));
  });
}
const pickedDevices = () => Object.keys(BOOKS).flatMap(b => S.tabs[b]).flatMap(t => t.devices).filter(d => S.pick && S.pick.has(keyOf(d) + d.sn));
function renderPick() {
  const bar = $('pickbar'), on = !!S.pick;
  $('pick').setAttribute('aria-pressed', on); $('pick').textContent = on ? 'เลิกเลือก' : 'เลือกหลายเครื่อง';
  bar.style.display = on ? '' : 'none'; bar.replaceChildren();
  if (!on) return;
  const devs = pickedDevices();
  bar.append(el('b', { text: 'เลือก ' + devs.length + ' เครื่อง' }),
    el('button', { type: 'button', class: 'btn gold', disabled: !devs.length, text: 'ทำรายการหาเครื่อง', onclick: () => openExport(devs) }),
    el('button', { type: 'button', class: 'btn teal', disabled: !devs.length, text: 'ย้าย', onclick: () => openMove(devs) }),
    el('button', { type: 'button', class: 'btn', text: 'เลือกทั้งหมดที่แสดง', onclick: () => { for (const { devs: shown } of visibleSets()) for (const d of shown) if (canMoveFrom(d.tab)) S.pick.add(keyOf(d) + d.sn); render(); } }),
    el('button', { type: 'button', class: 'btn', disabled: !devs.length, text: 'ล้างที่เลือก', onclick: () => { S.pick = new Set(); render(); } }));
}

/* ================= filtering + rendering ================= */
function booksSel() { return S.book === 'all' ? Object.keys(BOOKS) : [S.book]; }
function allTabs() { return booksSel().flatMap(b => S.tabs[b]); }
function haystack(d) { return [d.sym, d.sale, d.detail, d.desc, d.sn, d.remark, d.note, d.keep, d.group, d.status, d.battery, d.price, d.origin, d.extras.map(x => x[1]).join(' ')].join(' ').toLowerCase(); }
function visibleSets(skipModel) {
  const searching = S.q.trim() !== '';
  const toks = S.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const out = [];
  for (const tab of allTabs()) {
    if (S.tab === 'stock') { if (!searching && (!tab.cfg.add)) continue; }
    else if (tab.cfg.kind !== S.tab) continue;
    const devs = tab.devices.filter(d => {
      if (S.unlockF === 'locked' && !isLocked(d.unlock)) return false;
      if (S.unlockF === 'open' && !isOpen(d.unlock)) return false;
      if (S.foundF === 'no' && d.found) return false;
      if (S.foundF === 'yes' && !d.found) return false;
      if (!skipModel && S.model !== 'all' && MKEY(d.group || '—') !== S.model) return false;
      if (toks.length) { const h = haystack(d); for (const t of toks) if (!h.includes(t)) return false; }
      return true;
    });
    if (devs.length) out.push({ tab, devs });
  }
  return out;
}
function renderTop() {
  const seg = $('book-seg'); seg.replaceChildren();
  for (const [k, l] of [['all', Object.keys(BOOKS).length > 2 ? 'ทุกไฟล์' : 'ทั้งสองฝั่ง'], ...Object.entries(BOOKS).map(([k, v]) => [k, v.label])])
    seg.append(el('button', { type: 'button', 'aria-pressed': S.book === k, onclick: () => { S.book = k; S.tab = 'stock'; S.model = 'all'; render(); } }, k === 'all' ? null : coLogo(l), l));
  if (!HUB) seg.append(el('button', { type: 'button', text: '+ เพิ่มชีต', title: 'เชื่อม Google Sheet เพิ่ม / จัดการ', onclick: openBooks }));
  const mk = (id, opts, key) => { const s = $(id); s.replaceChildren(); for (const [v, l] of opts) s.append(el('button', { type: 'button', 'aria-pressed': S[key] === v, text: l, onclick: () => { S[key] = v; render(); } })); };
  mk('unlock-seg', [['all', 'ทุกสถานะ'], ['locked', 'ติด MDM'], ['open', 'ปลดแล้ว']], 'unlockF');
  mk('found-seg', [['all', 'ทั้งหมด'], ['no', 'ยังไม่เจอ'], ['yes', 'เจอแล้ว']], 'foundF');
  $('check-sw').classList.toggle('on', S.check);
  // tiles from stock tabs
  const stock = allTabs().filter(t => t.cfg.add).flatMap(t => t.devices);
  const locked = stock.filter(d => isLocked(d.unlock)).length, fnd = stock.filter(d => d.found).length;
  // RentDesk's home page shows these three numbers; nothing but counts is kept
  if (HUB && stock.length) try { localStorage.setItem('rentdesk.stats', JSON.stringify({ stock: stock.length, locked, missing: stock.length - fnd, book: S.book === 'all' ? 'ทุกไฟล์' : BOOKS[S.book].label, at: Date.now() })); } catch (e) {}
  const tiles = $('tiles'); tiles.replaceChildren();
  const tile = (cls, n, label, on, fn) => tiles.append(el('button', { type: 'button', class: 'tile ' + cls, 'aria-pressed': on, onclick: fn }, el('b', { text: String(n) }), el('span', { text: label })));
  tile('', stock.length, 'เครื่องในสต็อก', S.unlockF === 'all' && S.foundF === 'all', () => { S.unlockF = 'all'; S.foundF = 'all'; render(); });
  tile('bad', locked, 'ติด MDM รอปลด', S.unlockF === 'locked', () => { S.unlockF = S.unlockF === 'locked' ? 'all' : 'locked'; render(); });
  tile('ok', fnd, 'เจอแล้ว', S.foundF === 'yes', () => { S.foundF = S.foundF === 'yes' ? 'all' : 'yes'; render(); });
  tile('warn', stock.length - fnd, 'ยังไม่เจอ', S.foundF === 'no', () => { S.foundF = S.foundF === 'no' ? 'all' : 'no'; render(); });
  // tab + model dropdowns
  const kinds = new Map();
  for (const t of allTabs()) { if (t.cfg.kind === 'rules') continue; const k = t.cfg.kind; if (!kinds.has(k)) kinds.set(k, { label: t.cfg.label, n: 0 }); kinds.get(k).n += t.devices.length; }
  const ts = $('tab-sel');
  ts.replaceChildren(el('option', { value: 'stock', text: 'สต็อกทั้งหมด (' + stock.length + ')' }), ...[...kinds].map(([k, v]) => el('option', { value: k, text: v.label + ' (' + v.n + ')' })));
  if (![...ts.options].some(o => o.value === S.tab)) S.tab = 'stock';
  ts.value = S.tab;
  const cnt = new Map();
  for (const { devs } of visibleSets(true)) for (const d of devs) { const g = d.group || '—', k = MKEY(g); if (!cnt.has(k)) cnt.set(k, { g, n: 0 }); cnt.get(k).n++; }
  if (S.model !== 'all' && !cnt.has(S.model)) S.model = 'all';
  const marr = [...cnt.entries()].map(([k, v], i) => { const r = rankOf(v.g); return { k, g: v.g, n: v.n, r: r == null ? 1000 + i : r }; }).sort((a, b) => a.r - b.r);
  const ms = $('model-sel');
  ms.replaceChildren(el('option', { value: 'all', text: 'ทุกรุ่น' }), ...marr.map(m => el('option', { value: m.k, text: m.g + ' (' + m.n + ')' })));
  ms.value = S.model;
}

function devRow(d) {
  const ed = d.tab.editable;
  const row = el('div', { class: 'row' + (isLocked(d.unlock) ? ' locked' : '') + (d.found ? ' found' : '') + (d.busy ? ' busy' : '') + (S.touch === keyOf(d) ? ' touched' : ''), 'data-key': d.book + ':' + d.tab.sheetId + ':' + d.row0 });
  const pk = keyOf(d) + d.sn, picking = S.pick && canMoveFrom(d.tab);
  const fb = picking ? el('input', { type: 'checkbox', class: 'pk', 'aria-label': 'เลือก ' + devLabel(d), disabled: d.busy, onchange: e => { if (e.target.checked) S.pick.add(pk); else S.pick.delete(pk); renderPick(); } })
    : el('button', { type: 'button', class: 'fb', 'aria-pressed': d.found, 'aria-label': 'ติ๊กว่าเจอเครื่อง', disabled: !ed || d.busy, onclick: () => toggleFound(d) }, wic('check'));
  if (picking) fb.checked = S.pick.has(pk);
  const meta = el('div', { class: 'meta' });
  if (d.sn) meta.append(el('button', { type: 'button', class: 'sn', title: 'คลิกเพื่อคัดลอก SN', text: d.sn, onclick: () => { try { navigator.clipboard.writeText(d.sn).then(() => toast('คัดลอก ' + d.sn)).catch(() => {}); } catch (e) {} } }));
  if (d.battery) meta.append(el('span', { class: 'pill', text: 'แบต ' + d.battery }));
  if (d.price) meta.append(el('span', { class: 'pill price', text: d.price + ' บาท' }));
  if (d.keep) meta.append(el('span', { class: 'pill', text: d.keep }));
  for (const x of Faults.split(d.sym)) meta.append(el('span', { class: 'pill sym', text: x }));
  if (d.detail) meta.append(el('span', { class: 'pill', text: d.detail }));
  if (d.sale) meta.append(el('span', { class: 'pill', text: d.sale }));
  if (d.found && d.foundRaw && d.foundRaw.length > 1) meta.append(el('span', { class: 'pill', text: d.foundRaw }));
  if (S.q.trim() || S.tab !== 'stock') meta.append(el('span', { class: 'pill tag', text: (S.book === 'all' ? BOOKS[d.book].label + ' · ' : '') + d.tab.cfg.label }));
  for (const [h, v] of d.extras) meta.append(el('span', { class: 'pill', text: h + ': ' + v }));
  if (d.busy) meta.prepend(el('span', { class: 'pill wait' }, wic('wait'), ' กำลังบันทึกลง Google Sheet…'));
  const main = el('div', null, el('div', { class: 'desc', text: d.desc || '(ไม่มีรายละเอียด)' }), meta);
  if (d.remark) main.append(el('div', { class: 'remark', text: d.remark }));
  const st = el('div', { class: 'st' });
  if (d.unlock || d.tab.cols.unlock !== undefined) {
    const lk = isLocked(d.unlock), op = isOpen(d.unlock);
    st.append(el('span', { class: 'badge ' + (d.busy ? 'wait' : lk ? 'bad' : op ? 'ok' : 'na'), text: d.busy ? 'กำลังบันทึก…' : lk ? 'ติด MDM' : op ? 'ปลดแล้ว' : 'ยังไม่ระบุ' }));
    if (!op && ed && d.tab.cols.unlock !== undefined) st.append(el('button', { type: 'button', class: 'mdm', disabled: d.busy, text: 'ปลด MDM แล้ว', onclick: () => releaseMdm(d) }));
  }
  const noteBox = el('div', { class: 'note' });
  if (ed) {
    const inp = el('input', { type: 'text', value: d.note || '', placeholder: 'เพิ่มโน้ต…', 'aria-label': 'โน้ต', maxlength: '300' });
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') inp.blur(); });
    inp.addEventListener('change', () => { const v = inp.value.trim(); if (v !== (d.note || '')) saveField(d, { note: v }, 'บันทึกโน้ตแล้ว'); });
    noteBox.append(inp);
  } else if (d.note) noteBox.append(el('div', { class: 'remark', text: d.note }));
  const edc = el('div', { class: 'edc' }, ed ? el('button', { type: 'button', class: 'ed', text: 'แก้ไข', onclick: () => openEdit(d) }) : null,
    canMoveFrom(d.tab) ? el('button', { type: 'button', class: 'ed', disabled: d.busy, text: 'ย้าย', onclick: () => openMove([d]) }) : null);
  row.append(el('div', null, fb), main, st, noteBox, edc);
  return row;
}
function render() {
  document.documentElement.style.setProperty('--hh', (document.querySelector('.top').offsetHeight) + 'px');
  renderTop(); renderPick();
  const list = $('list'); list.replaceChildren();
  const stuck = S.ready && !S.pending ? pendingBox() : null;
  if (stuck) list.append(stuck);
  if (!S.ready) { list.append(el('div', { class: 'empty', text: S.error || 'กำลังโหลดข้อมูลจาก Google Sheets…' })); return; }
  const sets = visibleSets();
  if (!sets.length) { list.append(el('div', { class: 'empty', text: 'ไม่พบเครื่องตามเงื่อนไขนี้' })); return; }
  for (const { tab, devs } of sets) {
    const sec = el('section', { class: 'tabsec' });
    sec.append(el('div', { class: 'tabhead' }, el('span', { class: 'src' }, coLogo(BOOKS[tab.book].label), BOOKS[tab.book].label), tab.cfg.label, tab.hidden ? el('em', { text: '(แท็บซ่อน)' }) : null, el('em', { text: devs.length + ' เครื่อง' })));
    const groups = new Map();
    for (const d of devs) { const k = d.group || '—'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(d); }
    const box = el('div', { class: 'grp' });
    const gl = [...groups.entries()].map(([g, ds], i) => { const r = rankOf(g); if (r != null) ds.sort((a, b) => a.desc.localeCompare(b.desc, 'en', { numeric: true })); return { g, ds, k: r == null ? 1000 + i : r }; }).sort((a, b) => a.k - b.k);
    for (const { g, ds } of gl) {
      const lk = ds.filter(d => isLocked(d.unlock)).length;
      box.append(el('div', { class: 'grp-h' }, el('span', { class: 'gn', text: g }), el('small', { text: ds.length + ' เครื่อง' }), lk ? el('span', { class: 'lk', text: 'ติด MDM ' + lk }) : null));
      for (const d of ds) box.append(devRow(d));
    }
    sec.append(box); list.append(sec);
  }
}
function flashRow(dev) {
  const r = document.querySelector('[data-key="' + dev.book + ':' + dev.tab.sheetId + ':' + dev.row0 + '"]');
  if (r) { r.classList.add('flash'); r.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
}

/* ================= modals ================= */
function openModal(title, sub, body, foot) {
  const root = $('modal-root'); root.replaceChildren();
  const from = document.activeElement;
  let typed = false;
  const close = () => { root.replaceChildren(); if (from && from.isConnected && from.focus) from.focus(); };
  /* a click outside closes, but not over something already typed; Esc always closes */
  const veil = el('div', { class: 'veil', onclick: e => { if (e.target === veil && !typed) close(); } },
    el('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, el('h2', { text: title }), sub ? el('div', { class: 'sub', text: sub }) : null, body, foot(close)));
  veil.addEventListener('input', () => { typed = true; });
  veil.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key !== 'Tab') return;
    const all = [...veil.querySelectorAll('button, input, select, textarea')].filter(x => !x.disabled && x.offsetParent);
    if (!all.length) return;
    const first = all[0], last = all[all.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  root.append(veil);
  const start = veil.querySelector('.mbody input:not([type=checkbox]), .mbody select, .mbody textarea, button');
  if (start && start.focus) start.focus({ preventScroll: true });
  return close;
}
/* Flyphone stock is billed by MyRent */
const coLogo = label => { const n = /flyphone|my\s*rent/i.test(label) ? 'myrent' : /i\s*rent\s*pro/i.test(label) ? 'irentpro' : ''; return n ? el('img', { class: 'colg', src: 'logos/' + n + '.svg', alt: '' }) : null; };
const fld = (label, input, full) => el('div', { class: 'fld' + (full ? ' full' : '') }, el('label', { text: label }), input);
function findBySn(sn) {
  const out = []; if (!sn) return out;
  for (const b of Object.keys(S.tabs)) for (const t of S.tabs[b]) for (const d of t.devices) if (sameSn(d.sn, sn)) out.push(d);
  return out;
}
function modeKeep(tab) { const c = {}; for (const d of tab.devices) if (d.keep) c[d.keep] = (c[d.keep] || 0) + 1; return Object.entries(c).sort((a, b) => b[1] - a[1]).map(x => x[0])[0] || ''; }

function openAdd() {
  const st = { book: BOOKS[S.book] ? S.book : Object.keys(BOOKS)[0], typeDirty: false, descDirty: false };
  const body = el('div', { class: 'mbody' });
  const bookSel = el('select', { id: 'f-book' }, ...Object.entries(BOOKS).map(([k, v]) => el('option', { value: k, text: v.label })));
  const bookLogo = el('span', null), showLogo = () => bookLogo.replaceChildren(...[coLogo(BOOKS[bookSel.value].label)].filter(Boolean));
  const typeSel = el('select', { id: 'f-type' });
  const modelSel = el('select', { id: 'f-model' }, ...MODELS.map(m => el('option', { value: m, text: m })), el('option', { value: '__o', text: 'รุ่นอื่น (พิมพ์เอง)…' }));
  const modelOther = el('input', { id: 'f-model-o', type: 'text', placeholder: 'เช่น iPad Pro 11', style: 'display:none;margin-top:6px' });
  const storage = el('select', { id: 'f-storage' }, ...STORAGES.map(s => el('option', { value: s, text: s })));
  const color = el('input', { id: 'f-color', type: 'text', list: 'dl-color', placeholder: 'เช่น Gold' });
  const region = el('input', { id: 'f-region', type: 'text', list: 'dl-region', value: 'TH/A' });
  const desc = el('input', { id: 'f-desc', type: 'text' });
  const sn = el('input', { id: 'f-sn', type: 'text', placeholder: 'หมายเลขเครื่อง (SN)', autocomplete: 'off', style: 'font-family:var(--mono)' });
  const bat = el('input', { id: 'f-bat', type: 'text', inputmode: 'numeric', placeholder: 'เช่น 85' });
  const price = el('input', { id: 'f-price', type: 'text', inputmode: 'numeric', placeholder: 'เว้นว่างได้' });
  const unlock = el('select', { id: 'f-unlock' });
  function fillUnlock() { const was = isLocked(unlock.value), uv = unlockVals(st.book); unlock.replaceChildren(el('option', { value: uv.open, text: uv.open + ' (ปลดแล้ว)' }), el('option', { value: uv.locked, text: uv.locked + ' (ติด MDM)' })); unlock.value = was ? uv.locked : uv.open; }
  const keep = el('input', { id: 'f-keep', type: 'text' });
  const status = el('input', { id: 'f-status', type: 'text', placeholder: 'เช่น CS ใช้งาน' });
  const remark = el('textarea', { id: 'f-remark', placeholder: 'สภาพเครื่อง เช่น แบตแท้ ลำโพงปกติ…' });
  const note = el('input', { id: 'f-note', type: 'text', placeholder: 'โน้ตเพิ่มเติม' });
  const dup = el('div', { class: 'warnbox full', style: 'display:none' });
  const dupOk = el('input', { type: 'checkbox', id: 'f-dupok' });
  const dupRow = el('label', { class: 'inl full', style: 'display:none' }, dupOk, 'ยืนยันเพิ่มซ้ำ');
  const plan = el('div', { class: 'plan full' });
  const dls = el('div', null, el('datalist', { id: 'dl-color' }, ...COLORS.map(c => el('option', { value: c }))), el('datalist', { id: 'dl-region' }, ...REGIONS.map(c => el('option', { value: c }))));
  const faults = faultFields('', ''), fFaults = el('div', { class: 'full faults' }, faults.nodes);
  const fRemarkWrap = fld('สภาพเครื่อง / หมายเหตุ', remark, true);
  const fNoteWrap = fld('โน้ต', note, true);
  const fStatusWrap = fld('สถานะ', status);
  const fieldsPreview = [fld('บันทึกลง Google Sheet ไฟล์ไหน', el('div', { class: 'bkpick' }, bookLogo, bookSel)), fld('ประเภท / แท็บที่จะลง', typeSel), fld('รุ่น', el('div', null, modelSel, modelOther)), fld('ความจุ', storage), fld('สี', color), fld('โซนเครื่อง', region),
    fld('ชื่อเต็มในชีต', desc, true), fld('SN *', sn), fld('แบตเตอรี่ %', bat), fld('ราคา (เติมราคาสูงสุดของรุ่นนี้ให้)', price), fld('สถานะปลดล็อก', unlock), fld('ที่เก็บเครื่อง', keep), fStatusWrap, fFaults, fRemarkWrap, fNoteWrap, dup, dupRow, plan];
  body.append(...fieldsPreview, dls);

  const curModel = () => modelSel.value === '__o' ? modelOther.value.trim() : modelSel.value;
  const bookTabs = () => S.tabs[st.book].filter(t => t.cfg.add && t.cols.sn !== undefined);
  const curTab = () => bookTabs().find(t => t.title === typeSel.value);
  function fillTypes() {
    fillUnlock();
    typeSel.replaceChildren(...bookTabs().map(t => el('option', { value: t.title, text: t.cfg.label + ' — ' + t.title.trim() })));
    autoType();
  }
  function autoType() {
    if (st.typeDirty) return;
    const th = /^(TH|ZP)\/A$/i.test(region.value.trim());
    const want = bookTabs().find(t => t.cfg.kind === (th ? 'th' : 'fo'));
    if (want) typeSel.value = want.title;
  }
  function compose() {
    if (st.descDirty) return;
    desc.value = [curModel(), storage.value, color.value.trim(), region.value.trim()].filter(Boolean).join(' ');
  }
  function refresh() {
    modelOther.style.display = modelSel.value === '__o' ? '' : 'none';
    const t = curTab();
    keep.placeholder = '';
    if (!price.dataset.touched) price.value = topPrice(st.book, curModel(), storage.value) || '';
    if (t && !keep.dataset.touched) keep.value = modeKeep(t);
    fStatusWrap.style.display = t && t.cols.status !== undefined ? '' : 'none';
    fFaults.style.display = t && tracksFaults(t) ? '' : 'none';
    fNoteWrap.style.display = t && t.cols.remark === undefined ? 'none' : '';
    plan.textContent = t ? 'ไฟล์ ' + BOOKS[st.book].label + ' → ' + planText(t, curModel()) : 'ไม่พบแท็บปลายทางในไฟล์นี้';
    const hit = findBySn(sn.value.trim());
    dup.style.display = dupRow.style.display = hit.length ? '' : 'none';
    dup.textContent = hit.length ? 'มี SN นี้อยู่แล้ว: ' + hit.map(d => BOOKS[d.book].label + ' › ' + d.tab.cfg.label).join(', ') : '';
  }
  bookSel.value = st.book; showLogo();
  bookSel.addEventListener('change', () => { st.book = bookSel.value; showLogo(); st.typeDirty = false; keep.dataset.touched = ''; fillTypes(); refresh(); });
  typeSel.addEventListener('change', () => { st.typeDirty = true; keep.dataset.touched = ''; refresh(); });
  for (const e of [modelSel, modelOther, storage, color]) e.addEventListener('input', () => { compose(); refresh(); });
  region.addEventListener('input', () => { autoType(); compose(); refresh(); });
  desc.addEventListener('input', () => { st.descDirty = true; });
  keep.addEventListener('input', () => { keep.dataset.touched = '1'; });
  price.addEventListener('input', () => { price.dataset.touched = '1'; });
  sn.addEventListener('input', () => { sn.value = sn.value.toUpperCase().replace(/\s+/g, ''); refresh(); });
  fillTypes(); modelSel.value = 'iPhone 13'; compose(); refresh();

  openModal('เพิ่มเครื่องใหม่', 'ระบบวางเครื่องลงแท็บและกลุ่มรุ่นให้อัตโนมัติ โดยไม่แตะแถวอื่น', body, close => {
    const normal = el('button', { type: 'button', class: 'btn', text: 'เติมสภาพปกติ', onclick: () => { const b = parseFloat(String(bat.value).replace(/[^\d.]/g, '')); remark.value = (remark.value ? remark.value + ' ' : '') + (isNaN(b) ? '' : '• สุขภาพแบตเตอรี่ ' + b + '% ') + NORMAL_REMARK; } });
    const ok = el('button', { type: 'button', class: 'btn teal', text: 'เพิ่มลง Google Sheet' });
    ok.addEventListener('click', () => {
      const t = curTab();
      if (!t) return toast('ไม่พบแท็บปลายทาง', 'err');
      if (!curModel()) return toast('เลือกรุ่นก่อน', 'err');
      if (!sn.value.trim()) return toast('ใส่ SN ก่อน', 'err');
      if (!desc.value.trim()) return toast('ชื่อเต็มว่างอยู่', 'err');
      if (findBySn(sn.value.trim()).length && !dupOk.checked) return toast('SN ซ้ำ ติ๊กยืนยันเพิ่มซ้ำถ้าต้องการลงจริง', 'err');
      const f = { book: st.book, tabTitle: t.title, model: curModel(), desc: desc.value.trim(), sn: sn.value.trim(), battery: bat.value, price: price.value,
        unlock: unlock.value, keep: keep.value.trim(), status: status.value.trim(), remark: remark.value.trim(), note: note.value.trim(),
        sym: tracksFaults(t) ? faults.sym() : '', sale: tracksFaults(t) ? faults.sale() : '' };
      ok.disabled = true; ok.textContent = 'กำลังเพิ่ม…';
      const lg = logStart('เพิ่มเครื่อง · ' + f.desc + ' (' + f.sn + ') → ' + BOOKS[f.book].label);
      enqueue(() => addDevice(f)).then(where => { logEnd(lg, true, where); S.lastSync = new Date(); S.error = null; toast('เพิ่มแล้ว: ' + where, 'ok'); close(); render(); })
        .catch(e => { logEnd(lg, false, errMsg(e)); fail(e); ok.disabled = false; ok.textContent = 'เพิ่มลง Google Sheet'; reloadTab(f.book, f.tabTitle).then(render).catch(() => {}); });
    });
    return el('div', { class: 'mfoot' }, normal, el('button', { type: 'button', class: 'btn', text: 'ยกเลิก', onclick: close }), ok);
  });
}

/* The parts of "iPhone 13 Pro 128GB Sierra Blue TH/A". Whatever is not model, size or region counts as colour, so nothing is lost. */
function descParts(desc) {
  let rest = ' ' + String(desc || '') + ' ';
  const take = re => { const m = re.exec(rest); if (!m) return ''; rest = rest.slice(0, m.index) + ' ' + rest.slice(m.index + m[0].length); return m[0].trim(); };
  const model = [...MODELS].sort((a, b) => b.length - a.length).find(m => new RegExp('\\b' + m.replace(/ /g, '\\s*') + '\\b', 'i').test(rest)) || '';
  if (model) take(new RegExp('\\b' + model.replace(/ /g, '\\s*') + '\\b', 'i'));
  const storage = take(/\b\d+\s?(GB|TB)\b/i).replace(/\s/g, '').toUpperCase();
  const region = take(/(?<![A-Za-z])[A-Z]{1,2}(?:,\s?[A-Z]{1,2})?\/A(?![A-Za-z])/);
  return { model, storage, color: rest.replace(/\s+/g, ' ').trim(), region };
}
function openEdit(d) {
  const t = d.tab, body = el('div', { class: 'mbody' });
  const f = {};
  const add = (key, label, input, full) => { f[key] = input; if (key === 'found' || key === 'note' || t.cols[key] !== undefined) body.append(fld(label, input, full)); };
  /* name and serial */
  const parts = descParts(d.desc);
  const desc = el('input', { type: 'text', value: d.desc });
  const sn = el('input', { type: 'text', value: d.sn, autocomplete: 'off', style: 'font-family:var(--mono)' });
  const model = el('input', { type: 'text', list: 'ed-model', value: parts.model }), storage = el('input', { type: 'text', list: 'ed-storage', value: parts.storage });
  const color = el('input', { type: 'text', list: 'ed-color', value: parts.color }), region = el('input', { type: 'text', list: 'ed-region', value: parts.region });
  const dl = (id, list) => el('datalist', { id }, ...list.map(x => el('option', { value: x })));
  const dup = el('div', { class: 'warnbox full', style: 'display:none' });
  const dupOk = el('input', { type: 'checkbox' }), dupRow = el('label', { class: 'inl full', style: 'display:none' }, dupOk, 'ยืนยันใช้ SN ซ้ำ');
  const move = el('input', { type: 'checkbox' }), moveText = el('span'), moveRow = el('label', { class: 'inl full', style: 'display:none' }, move, moveText);
  move.checked = true;
  if (t.cols.desc !== undefined) body.append(fld('รุ่น', model), fld('ความจุ', storage), fld('สี', color), fld('โซนเครื่อง', region), fld('ชื่อเต็มในชีต', desc, true), moveRow);
  if (t.cols.sn !== undefined) body.append(fld('SN', sn, true), dup, dupRow);
  body.append(dl('ed-model', MODELS), dl('ed-storage', STORAGES), dl('ed-color', COLORS), dl('ed-region', REGIONS));
  const clashes = () => (sameSn(sn.value.trim(), d.sn) ? [] : findBySn(sn.value.trim()));
  /* a new model name under an old heading: offer to move the row */
  const newModel = () => {
    const m = descParts(desc.value).model, under = t.groups.find(g => g.rows.some(r => r.row0 === d.row0));
    return m && desc.value.trim() !== d.desc && under && under.isHeader && canMoveFrom(t) && MKEY(under.model) !== MKEY(m) ? m : '';
  };
  const check = () => {
    const hit = clashes();
    dup.style.display = dupRow.style.display = hit.length ? '' : 'none';
    dup.textContent = hit.length ? 'SN นี้มีอยู่แล้ว: ' + hit.map(x => BOOKS[x.book].label + ' › ' + x.tab.cfg.label).join(', ') : '';
    const m = newModel();
    moveRow.style.display = m ? '' : 'none'; moveText.textContent = 'ย้ายแถวไปอยู่ใต้หัวรุ่น ' + m + ' ด้วย';
  };
  for (const e of [model, storage, color, region]) e.addEventListener('input', () => { desc.value = [model, storage, color, region].map(x => x.value.trim()).filter(Boolean).join(' '); check(); });
  desc.addEventListener('input', () => { const p = descParts(desc.value); model.value = p.model; storage.value = p.storage; color.value = p.color; region.value = p.region; check(); });
  sn.addEventListener('input', () => { sn.value = sn.value.toUpperCase().replace(/\s+/g, ''); check(); });
  /* the rest */
  add('unlock', 'สถานะปลดล็อก', el('select', null, ...[unlockVals(d.book).open, unlockVals(d.book).locked, ''].map(v => el('option', { value: v, text: v || '(ว่าง)' }))));
  if (f.unlock) { const cur = d.unlock; if (![...f.unlock.options].some(o => o.value === cur)) f.unlock.append(el('option', { value: cur, text: cur })); f.unlock.value = cur; }
  add('battery', 'แบตเตอรี่', el('input', { type: 'text', inputmode: 'numeric', value: d.battery }));
  const top = d.price ? 0 : topPrice(d.book, priceModel(d), storageOf(d.desc));
  add('price', top ? 'ราคา (เติมให้แล้ว กดบันทึกจึงลงชีต)' : 'ราคา', el('input', { type: 'text', inputmode: 'numeric', value: top ? String(top) : d.price }));
  add('keep', 'ที่เก็บเครื่อง', el('input', { type: 'text', value: d.keep }));
  add('status', 'สถานะ', el('input', { type: 'text', value: d.status }));
  add('remark', 'สภาพเครื่อง / หมายเหตุ', el('textarea', null), true); if (f.remark) f.remark.value = d.remark;
  add('note', 'โน้ต', el('input', { type: 'text', value: d.note }), true);
  const faults = tracksFaults(t) ? faultFields(d.sym, d.sale) : null;
  const detailBox = tracksFaults(t) ? el('textarea', null) : null; if (detailBox) detailBox.value = d.detail || '';
  if (faults) body.append(el('div', { class: 'full faults' }, faults.nodes, fld('รายละเอียดอาการ', detailBox, true)));
  const fc = el('input', { type: 'checkbox' }); fc.checked = d.found;
  body.append(el('label', { class: 'inl full' }, fc, 'เจอเครื่องแล้ว'));
  openModal('แก้ไขเครื่อง', BOOKS[d.book].label + ' › ' + t.title.trim() + ' (แถว ' + (d.row0 + 1) + ')', body, close => {
    const ok = el('button', { type: 'button', class: 'btn teal', text: 'บันทึกลง Google Sheet' });
    ok.addEventListener('click', () => {
      const ch = {};
      for (const k of ['unlock', 'battery', 'price', 'keep', 'status', 'remark', 'note']) {
        if (!f[k] || (t.cols[k] === undefined && k !== 'note')) continue;
        const v = f[k].value.trim(); if (v !== (d[k] || '')) ch[k] = v;
      }
      for (const [k, input] of [['desc', desc], ['sn', sn]]) {
        const v = input.value.trim();
        if (t.cols[k] === undefined || v === d[k]) continue;
        if (!v) return toast(k === 'sn' ? 'SN ว่างไม่ได้' : 'ชื่อเครื่องว่างไม่ได้', 'err');
        ch[k] = v;
      }
      if (faults) for (const k of ['sym', 'sale']) { const v = faults[k](); if (v !== (d[k] || '')) ch[k] = v; }
      if (detailBox && detailBox.value.trim() !== (d.detail || '')) ch.detail = detailBox.value.trim();
      if (ch.sn && clashes().length && !dupOk.checked) return toast('SN ซ้ำ ติ๊กยืนยันถ้าต้องการใช้จริง', 'err');
      if (fc.checked !== d.found) ch.found = fc.checked;
      if (!Object.keys(ch).length) { close(); return; }
      const under = move.checked ? newModel() : '';
      close();
      saveField(d, ch, 'บันทึกแล้ว').then(saved => {
        if (!saved || !under) return;
        const lg = logStart('ย้ายไปหัวรุ่น ' + under);
        enqueue(() => regroupDevice(d.book, ch.sn || d.sn, ch.desc || d.desc, t.title, under))
          .then(where => { logEnd(lg, true, where); render(); }).catch(e => { logEnd(lg, false, errMsg(e)); fail(e, 'ย้ายเครื่อง'); });
      });
    });
    return el('div', { class: 'mfoot' }, el('button', { type: 'button', class: 'btn', text: 'ปิด', onclick: close }), ok);
  });
}

/* ================= what counts as faulty ================= */
const tracksFaults = t => t.editable && (t.cfg.kind === 'pb' || t.cfg.kind === 'sc' || t.cols.sym !== undefined || t.cols.sale !== undefined);
const rulesTab = book => (S.tabs[book] || []).find(t => t.rules && Faults.read(t.rules));
function criteria() {
  const book = Object.keys(BOOKS).find(rulesTab);
  return book ? Faults.read(rulesTab(book).rules) : Faults.copy(Faults.DEFAULTS);
}
/* symptom tick boxes and the kind of sale, for the edit and add forms */
function faultFields(sym, sale) {
  const c = criteria(), have = Faults.split(sym);
  const names = c.symptoms.map(s => s.name);
  const list = c.symptoms.concat(have.filter(x => !names.includes(x)).map(name => ({ group: 'ที่บันทึกไว้เดิม', name }))); /* never lose what the Sheet already says */
  const boxes = [], by = new Map();
  for (const s of list) { if (!by.has(s.group)) by.set(s.group, []); by.get(s.group).push(s.name); }
  const nodes = [el('label', { class: 'cap', text: 'อาการ (เลือกได้หลายข้อ)' })];
  for (const [g, items] of by) nodes.push(el('fieldset', null, el('legend', { text: g || 'อื่น ๆ' }), ...items.map(name => {
    const box = el('input', { type: 'checkbox', value: name }); box.checked = have.includes(name); boxes.push(box);
    return el('label', { class: 'inl' }, box, name);
  })));
  const sel = el('select', null, el('option', { value: '', text: 'ยังไม่จัดประเภท' }), ...[...c.sales, ...(sale && !c.sales.includes(sale) ? [sale] : [])].map(v => el('option', { value: v, text: v })));
  sel.value = sale || '';
  nodes.push(fld('ประเภทการขาย', sel));
  return { nodes, sym: () => Faults.join(boxes.filter(b => b.checked).map(b => b.value)), sale: () => sel.value };
}
/* One list for the shop: it is written to every connected Sheet, in a tab of its own that holds no serial numbers. */
async function saveRules(c) {
  const books = Object.keys(BOOKS), rows = Faults.rows(c);
  for (const book of books) {
    await loadBook(book);
    let tab = S.tabs[book].find(t => t.title.trim() === Faults.TAB);
    if (tab && tab.used >= 0 && !Faults.read(tab.rules)) throw new Error('ไฟล์ ' + BOOKS[book].label + ' มีแท็บ “' + Faults.TAB + '” ที่ใช้ทำอย่างอื่นอยู่ จึงไม่เขียนทับ');
    const reqs = [], sheetId = tab ? tab.sheetId : 100000 + Math.floor(Math.random() * 1000000000);
    const height = Math.max(rows.length, tab ? tab.rules.length : 0);
    if (!tab) reqs.push({ addSheet: { properties: { sheetId, title: Faults.TAB, gridProperties: { rowCount: Math.max(100, height + 20), columnCount: 3, frozenRowCount: 1 } } } },
      { updateDimensionProperties: { range: { sheetId, dimension: 'COLUMNS', startIndex: 0, endIndex: 3 }, properties: { pixelSize: 200 }, fields: 'pixelSize' } });
    else if (height > tab.rowCount) reqs.push({ appendDimension: { sheetId, dimension: 'ROWS', length: height - tab.rowCount } });
    reqs.push({ updateCells: { range: { sheetId, startRowIndex: 0, endRowIndex: height, startColumnIndex: 0, endColumnIndex: 3 },
      rows: rows.map((r, i) => ({ values: r.map(v => Object.assign(typeof v === 'number' ? cell.n(v) : v === '' ? cell.e() : cell.s(v), i ? {} : { userEnteredFormat: { textFormat: { bold: true } } })) })),
      fields: 'userEnteredValue,userEnteredFormat.textFormat.bold' } });
    await batch(book, reqs);
    await loadBook(book);
  }
  return books.length;
}
function openRules() {
  const c = criteria(), body = el('div', { class: 'mbody' });
  const battery = el('input', { type: 'text', inputmode: 'numeric', value: String(c.battery || ''), placeholder: 'เว้นว่าง = ไม่ใช้แบตเป็นเกณฑ์' });
  const list = (items, make) => {
    const box = el('div', { class: 'rules' });
    const add = x => {
      const r = make(x), row = el('div', { class: 'rule' }, r.inputs, el('button', { type: 'button', class: 'btn', text: 'ลบ', 'aria-label': 'ลบรายการ', onclick: () => row.remove() }));
      row.read = r.read; box.append(row); return row;
    };
    items.forEach(add);
    return { box, add, values: () => [...box.children].map(r => r.read()) };
  };
  const symptoms = list(c.symptoms, s => {
    const g = el('input', { type: 'text', value: s.group, placeholder: 'หมวด', 'aria-label': 'หมวด', list: 'dl-group' }), n = el('input', { type: 'text', value: s.name, placeholder: 'อาการ', 'aria-label': 'อาการ' });
    return { inputs: [g, n], read: () => ({ group: Faults.clean(g.value), name: Faults.clean(n.value) }) };
  });
  const sales = list(c.sales, s => { const n = el('input', { type: 'text', value: s, placeholder: 'ประเภทการขาย', 'aria-label': 'ประเภทการขาย' }); return { inputs: [n], read: () => Faults.clean(n.value) }; });
  body.append(el('datalist', { id: 'dl-group' }, ...[...new Set(c.symptoms.map(s => s.group))].map(g => el('option', { value: g }))),
    fld('แบตต่ำกว่ากี่ % ถือว่ามีปัญหา', battery, true),
    el('div', { class: 'full' }, el('label', { class: 'cap', text: 'อาการเสีย' }), symptoms.box, el('button', { type: 'button', class: 'btn', text: '+ เพิ่มอาการ', onclick: () => symptoms.add({ group: '', name: '' }).querySelector('input').focus() })),
    el('div', { class: 'full' }, el('label', { class: 'cap', text: 'ประเภทการขาย' }), sales.box, el('button', { type: 'button', class: 'btn', text: '+ เพิ่มประเภท', onclick: () => sales.add('').querySelector('input').focus() })),
    el('div', { class: 'plan full', text: 'บันทึกลงแท็บ “' + Faults.TAB + '” ในทุกไฟล์ที่เชื่อมไว้ (สร้างให้ถ้ายังไม่มี) แก้ในชีตโดยตรงก็ได้ ข้อมูลเครื่องเดิมไม่ถูกแก้' }));
  openModal('เกณฑ์เครื่องมีปัญหา', Object.keys(BOOKS).some(rulesTab) ? 'อ่านจากแท็บในชีต' : 'ยังใช้รายการเริ่มต้น ตรวจแล้วกดบันทึกเพื่อเก็บลงชีต', body, close => {
    const ok = el('button', { type: 'button', class: 'btn teal', text: 'บันทึกลง Google Sheet' });
    ok.addEventListener('click', () => {
      const raw = battery.value.trim(), pct = raw === '' ? 0 : Number(raw.replace('%', ''));
      if (!(pct >= 0 && pct <= 100)) return toast('แบต % ต้องเป็นตัวเลข 0 ถึง 100', 'err');
      const next = Faults.read(Faults.rows({ battery: pct, symptoms: symptoms.values().filter(s => s.name), sales: sales.values().filter(Boolean) }));
      ok.disabled = true; ok.textContent = 'กำลังบันทึก…';
      const lg = logStart('บันทึกเกณฑ์เครื่องมีปัญหา');
      enqueue(() => saveRules(next)).then(n => { logEnd(lg, true, n + ' ไฟล์'); close(); toast('บันทึกเกณฑ์แล้ว', 'ok'); })
        .catch(e => { logEnd(lg, false, errMsg(e)); fail(e, 'บันทึกเกณฑ์'); ok.disabled = false; ok.textContent = 'บันทึกลง Google Sheet'; }).finally(() => { setSync(); render(); });
    });
    return el('div', { class: 'mfoot' }, el('button', { type: 'button', class: 'btn', text: 'ปิด', onclick: close }), ok);
  });
}

/* ================= list for finding devices ================= */
function openExport(devs) {
  const body = el('div', { class: 'mbody' });
  const name = el('input', { type: 'text', value: 'เช็คหาเครื่อง', maxlength: '60' });
  const group = el('select', null, el('option', { value: 'keep', text: 'ที่เก็บ' }), el('option', { value: 'model', text: 'รุ่น' }));
  const price = el('input', { type: 'checkbox' }); price.checked = true;
  body.append(fld('ชื่อรายการ', name, true), fld('จัดกลุ่มตาม', group), el('label', { class: 'inl' }, price, 'ใส่ราคา'),
    el('div', { class: 'plan full', text: (HUB ? 'กด “ส่งขึ้นมือถือ” รายการจะอยู่ในแท็บ “รายการหาเครื่อง” บนเว็บมือถือ หรือบันทึกเป็นไฟล์ส่งทาง LINE ก็ได้' : 'ได้ไฟล์หน้าเว็บ 1 ไฟล์ ส่งทาง LINE แล้วเปิดบนมือถือ') + ' · มีเฉพาะรุ่น SN แบต กล่อง ที่เก็บ และราคาถ้าเลือก ไม่มีหมายเหตุ สถานะ หรือข้อมูลลูกค้า และไม่แก้ข้อมูลในชีต' }));
  const items = () => devs.map(d => FindPage.item(d, BOOKS[d.book].label, descParts(d.desc)));
  openModal('ทำรายการหาเครื่อง', devs.length + ' เครื่อง', body, close => {
    const save = el('button', { type: 'button', class: HUB ? 'btn' : 'btn teal', text: 'บันทึกไฟล์' });
    const copy = el('button', { type: 'button', class: 'btn', text: 'คัดลอกเป็นข้อความ' });
    const opts = () => ({ name: name.value.trim() || 'เช็คหาเครื่อง', group: group.value, price: price.checked, now: new Date() });
    save.addEventListener('click', () => {
      const o = opts(), url = URL.createObjectURL(new Blob([FindPage.page(items(), o)], { type: 'text/html' }));
      const a = el('a', { href: url, download: FindPage.fileName(o, devs.length) });
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
      close(); S.pick = null; render(); toast('บันทึกไฟล์ลงโฟลเดอร์ดาวน์โหลดแล้ว', 'ok');
    });
    copy.addEventListener('click', () => {
      navigator.clipboard.writeText(FindPage.text(items(), opts())).then(() => toast('คัดลอกแล้ว วางใน LINE ได้เลย', 'ok')).catch(() => toast('คัดลอกไม่ได้ ใช้ปุ่มบันทึกไฟล์แทน', 'err'));
    });
    const send = HUB && el('button', { type: 'button', class: 'btn teal', text: 'ส่งขึ้นมือถือ' });
    if (send) send.addEventListener('click', async () => {
      const o = opts();
      if (devs.length > 500) return toast('ส่งได้ครั้งละไม่เกิน 500 เครื่อง', 'err');
      send.disabled = true; send.textContent = 'กำลังส่ง…';
      const lg = logStart('ส่งรายการหาเครื่องขึ้นมือถือ');
      try {
        await HUB.call('/api/find-list', { name: o.name.slice(0, 60), items: items().map(x => forPhone(x, o.price)) });
        logEnd(lg, true, devs.length + ' เครื่อง');
        close(); S.pick = null; render(); toast('ส่งแล้ว เปิดแท็บ “รายการหาเครื่อง” บนมือถือ', 'ok');
      } catch (e) {
        logEnd(lg, false);
        send.disabled = false; send.textContent = 'ส่งขึ้นมือถือ';
        fail(e, 'ส่งรายการขึ้นมือถือ');
      }
    });
    return el('div', { class: 'mfoot' }, el('button', { type: 'button', class: 'btn', text: 'ปิด', onclick: close }), copy, save, send || null);
  });
}
/* What a list on the phone carries: the same fields as the file, nothing about customers. */
function forPhone(x, withPrice) {
  const out = { sn: String(x.sn || '').slice(0, 200), price: withPrice ? x.price || 0 : 0, box: !!x.box };
  for (const k of ['side', 'desc', 'model', 'storage', 'color', 'region', 'battery', 'keep']) if (x[k]) out[k] = String(x[k]).slice(0, 200);
  return out;
}

/* ================= manage sheets ================= */
const bookIdFrom = s => { const m = String(s).match(/\/spreadsheets\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]+)/); if (m) return m[1]; const r = String(s).trim(); return /^[a-zA-Z0-9_-]{20,}$/.test(r) ? r : ''; };
function openBooks() {
  const body = el('div', { class: 'mbody' }), list = el('div', { class: 'full' });
  const draw = () => list.replaceChildren(...Object.entries(BOOKS).map(([k, v]) => el('div', { class: 'inl', style: 'justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--line)' },
    el('span', null, coLogo(v.label), el('b', { text: v.label }), ' ', el('small', { style: 'color:var(--muted)', text: v.id.slice(0, 10) + '… · ' + (S.tabs[k] || []).length + ' แท็บ' })),
    v.custom ? el('button', { type: 'button', class: 'btn', text: 'เอาออก', onclick: async () => { if (S.pending) return toast('กำลังบันทึกอยู่ รอสักครู่'); if (HUB) try { await HUB.call('/api/sheets/remove', { slot: v.key }); } catch (e) { return fail(e, 'เอาชีตออก'); } delete BOOKS[k]; delete S.tabs[k]; if (S.book === k) S.book = 'all'; saveCustomBooks(); draw(); render(); } })
             : el('small', { style: 'color:var(--muted)', text: 'ค่าเริ่มต้น' }))));
  draw();
  const url = el('input', { type: 'text', id: 'b-url', placeholder: 'วางลิงก์ Google Sheet หรือ ID' });
  const name = el('input', { type: 'text', id: 'b-name', placeholder: 'เช่น ร้านสาขา 2' });
  body.append(list, fld('ลิงก์ Google Sheet', url, true), fld('ชื่อที่แสดง', name, true),
    el('div', { class: 'plan full', text: 'ไฟล์ใหม่ต้องมีหัวตารางที่มีคำว่า Items, Article Description, SN เหมือนสองไฟล์เดิม แท็บที่ชื่อไม่ตรงกับชุดเดิมจะถูกจัดเป็นแท็บสต็อก ติ๊กเจอเครื่อง ปลด MDM และเพิ่มเครื่องได้ ' + (HUB ? 'ใช้บัญชี Google จาก RentDesk' : 'รายการที่เพิ่มจะจำไว้ในเบราว์เซอร์นี้') }));
  openModal('Google Sheet ที่เชื่อมไว้', 'เพิ่มไฟล์ใหม่ แล้วเลือกไฟล์ที่ปุ่มด้านบนหรือในฟอร์มเพิ่มเครื่อง', body, close => {
    const ok = el('button', { type: 'button', class: 'btn teal', text: 'เพิ่มและเชื่อม' });
    ok.addEventListener('click', () => {
      const id = bookIdFrom(url.value);
      if (!id) return toast('ลิงก์หรือ ID ไม่ถูกต้อง', 'err');
      if (Object.values(BOOKS).some(b => b.id === id)) return toast('ไฟล์นี้เชื่อมไว้แล้ว', 'err');
      if (HUB) {
        ok.disabled = true; ok.textContent = 'กำลังเชื่อม…';
        HUB.call('/api/sheets/add', { app: 'renting', sheet: id, name: name.value }).then(async r => { await hubBooks(); await loadAll(); S.book = r.key.split('/')[1]; S.tab = 'stock'; toast('เชื่อม ' + BOOKS[S.book].label + ' แล้ว', 'ok'); url.value = ''; name.value = ''; draw(); render(); })
          .catch(e => fail(e, 'เชื่อมชีต')).finally(() => { ok.disabled = false; ok.textContent = 'เพิ่มและเชื่อม'; });
        return;
      }
      const key = 'b' + id.slice(0, 8), label = name.value.trim() || ('Sheet ' + (Object.keys(BOOKS).length + 1));
      BOOKS[key] = { id, label, custom: true }; S.tabs[key] = [];
      ok.disabled = true; ok.textContent = 'กำลังเชื่อม…';
      loadBook(key).then(() => { saveCustomBooks(); S.book = key; S.tab = 'stock'; toast('เชื่อม ' + label + ' แล้ว', 'ok'); url.value = ''; name.value = ''; draw(); render(); })
        .catch(e => { delete BOOKS[key]; delete S.tabs[key]; fail(e, 'เชื่อมชีต'); })
        .finally(() => { ok.disabled = false; ok.textContent = 'เพิ่มและเชื่อม'; });
    });
    return el('div', { class: 'mfoot' }, el('button', { type: 'button', class: 'btn', text: 'ปิด', onclick: close }), ok);
  });
}

/* ================= send to phone ================= */
/* The phone website shows the Sheets the shop has shared through RentDesk; what a person may change there follows their rights. */
const PHONE_URL = 'https://rentdesk-th.pages.dev/?openExternalBrowser=1';
function openPhone() {
  const names = Object.values(BOOKS).map(b => b.label).join(', ') || 'ยังไม่ได้เชื่อมชีต';
  const link = el('input', { type: 'text', readonly: true, value: PHONE_URL });
  const body = el('div', { class: 'mbody' },
    el('div', { class: 'plan full', text: 'ชีตสต็อกที่จะส่ง: ' + names + ' · บนมือถือค้นหา สแกน กด “เจอ” และเพิ่มหรือแก้เครื่องได้ตามสิทธิ์ของบัญชี เครื่องพนักงานจะเชื่อมชีตชุดนี้ให้เอง พนักงานต้องได้รับแชร์ชีตใน Google Sheets ด้วย' }),
    fld('ลิงก์สำหรับเปิดบนมือถือ (ล็อกอินด้วยบัญชี Google ของร้าน)', link, true));
  openModal('ส่งสต็อกไปมือถือ', '', body, close => {
    const copy = el('button', { type: 'button', class: 'btn', text: 'คัดลอกลิงก์', onclick: () => {
      navigator.clipboard.writeText(PHONE_URL).then(() => toast('คัดลอกลิงก์แล้ว ส่งเข้ามือถือได้เลย', 'ok')).catch(() => { link.select(); toast('คัดลอกไม่ได้ กด Ctrl+C', 'err'); });
    } });
    const send = el('button', { type: 'button', class: 'btn teal', text: 'ส่งขึ้นมือถือ' });
    send.addEventListener('click', async () => {
      send.disabled = true; send.textContent = 'กำลังส่ง…';
      const lg = logStart('ส่งสต็อกไปมือถือ');
      try {
        const r = await HUB.call('/api/admin/publish-stock', {});
        logEnd(lg, true, r.names.join(', '));
        send.textContent = 'ส่งแล้ว';
      } catch (e) {
        logEnd(lg, false);
        send.disabled = false; send.textContent = 'ส่งขึ้นมือถือ';
        fail(e, 'ส่งสต็อกไปมือถือ');
      }
    });
    return el('div', { class: 'mfoot' }, el('button', { type: 'button', class: 'btn', text: 'ปิด', onclick: close }), copy, send);
  });
}
/* Only the shop's admin may share Sheets; the Hub and the server check that again. */
async function showPhoneButton() {
  try {
    const who = await HUB.call('/api/backoffice');
    $('to-phone').hidden = !(who.on && who.state === 'ok' && who.role === 'admin');
  } catch (e) { $('to-phone').hidden = true; }
}
$('to-phone').addEventListener('click', openPhone);

/* ================= boot ================= */
let qTimer = null;
$('q').addEventListener('input', e => { clearTimeout(qTimer); qTimer = setTimeout(() => { S.q = e.target.value; render(); }, 120); });
$('q').addEventListener('keydown', e => {
  if (e.key !== 'Enter' || !S.check) return;
  const v = e.target.value.trim(); if (!v) return;
  const hits = allTabs().filter(t => t.cfg.add).flatMap(t => t.devices).filter(d => sameSn(d.sn, v));
  if (hits.length === 1) {
    const d = hits[0];
    e.target.value = ''; S.q = '';
    if (d.found) { toast('เจอแล้วก่อนหน้านี้: ' + d.desc); render(); flashRow(d); }
    else { toggleFound(d, true); toast('เจอแล้ว: ' + d.desc, 'ok'); }
  } else if (!hits.length) toast('ไม่พบ SN นี้ในสต็อก: ' + v, 'err');
  else toast('พบ SN นี้ ' + hits.length + ' แถว เลือกจากรายการด้านล่าง', 'err');
});
$('tab-sel').addEventListener('change', e => { S.tab = e.target.value; S.model = 'all'; render(); });
$('model-sel').addEventListener('change', e => { S.model = e.target.value; render(); });
$('check-mode').addEventListener('change', e => { S.check = e.target.checked; render(); if (S.check) $('q').focus(); });
$('reload').addEventListener('click', () => { if (S.pending) return toast('กำลังบันทึกอยู่ รอสักครู่'); if (HUB) return hubStart().then(() => { if (S.ready && !S.error) toast('โหลดข้อมูลล่าสุดแล้ว', 'ok'); }); if (!token) return toast('กดเข้าสู่ระบบ Google ก่อน', 'err'); loadAll().then(() => toast('โหลดข้อมูลล่าสุดแล้ว', 'ok')); });
$('add').addEventListener('click', () => { if (!Object.keys(BOOKS).length) return toast(HUB ? 'เชื่อมชีตในหน้าตั้งค่าของ RentDesk' : 'ยังไม่มี Google Sheet ใน config.js กด "+ เพิ่มชีต"', 'err'); if (!S.ready) return toast('ยังโหลดข้อมูลไม่เสร็จ'); openAdd(); });
setInterval(() => { if ((HUB || token) && !document.hidden && !S.pending && S.ready && !$('modal-root').firstChild) loadAll(); }, 180000);

async function signIn(interactive) {
  await getToken(interactive);
  $('login').style.display = 'none';
  await loadAll();
}
$('pick').addEventListener('click', () => { S.pick = S.pick ? null : new Set(); render(); });
$('moves').addEventListener('click', openMoveHistory);
$('rules').addEventListener('click', () => { if (!S.ready) return toast('ยังโหลดข้อมูลไม่เสร็จ'); openRules(); });
$('find-list').addEventListener('click', () => {
  if (S.pick && pickedDevices().length) return openExport(pickedDevices());
  if (!S.ready) return toast('ยังโหลดข้อมูลไม่เสร็จ');
  S.pick = S.pick || new Set(); render(); toast('ติ๊กเครื่องที่ต้องการหา แล้วกด “ทำรายการหาเครื่อง”');
});
(async function boot() {
  render(); setSync();
  if (HUB) {
    $('login').style.display = 'none'; document.querySelector('.brand small')?.remove();
    addEventListener('workhub-sheets', () => { if (!S.pending && !$('modal-root').firstChild) hubStart(); });
    showPhoneButton();
    return hubStart();
  }
  await new Promise(r => { const s = el('script', { src: 'https://accounts.google.com/gsi/client' }); s.onload = s.onerror = r; document.head.append(s); });
  const note = t => $('list').replaceChildren(el('div', { class: 'empty', text: t }));
  if (!CFG.clientId) { note('ยังไม่ได้ตั้งค่า config.js (clientId) ดูขั้นตอนใน README.md'); $('login').style.display = 'none'; return; }
  for (let i = 0; i < 100 && !(window.google && google.accounts); i++) await new Promise(r => setTimeout(r, 100));
  if (!(window.google && google.accounts)) { note('โหลดตัวล็อกอินของ Google ไม่ได้ ตรวจอินเทอร์เน็ตแล้วรีเฟรช'); return; }
  initAuth();
  $('login').addEventListener('click', () => signIn(true).catch(e => fail(e)));
  S.error = 'ยังไม่ได้เข้าสู่ระบบ'; setSync(); note('กด "เข้าสู่ระบบ Google" ที่มุมขวาบนเพื่อโหลดข้อมูลจากชีต');
  let silent = false; try { silent = localStorage.getItem('renting-signed-in') === '1'; } catch (e) {}
  if (silent) signIn(false).catch(() => {});
})();
