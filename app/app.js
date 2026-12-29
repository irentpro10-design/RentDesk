/* RentDesk on the phone: view only. Nothing here writes to a Sheet or to the back office.
   Sign-in tokens stay in memory, never in browser storage. All data is put on the page with textContent. */
(() => {
  'use strict';
  if (window.top !== window.self) return; // never run inside someone else's frame

  const CFG = window.RD_CONFIG;
  const $ = id => document.getElementById(id);
  const LIMIT = 100;
  const STOCK_APPS = ['renting', 'invoicemaker'];
  const SHEET_ID = /^[A-Za-z0-9_-]{25,80}$/;

  let session = null; // { access, refresh, expires }
  let me = null; // { email, name, admin, apps, sheets }
  let sheetsToken = null; // { access, expires }
  let tokenClient = null;
  let devices = [], stockLoaded = false, bills = null, pay = null;

  /* ---------- small helpers ---------- */
  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'on') for (const [ev, fn] of Object.entries(v)) n.addEventListener(ev, fn);
      else if (v !== null && v !== undefined && v !== false) n.setAttribute(k, v);
    }
    for (const kid of kids) if (kid !== null && kid !== undefined && kid !== false && kid !== '') n.append(kid instanceof Node ? kid : String(kid));
    return n;
  }
  const baht = n => Number(n || 0).toLocaleString('en-US') + ' ฿';
  const thDate = s => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(s || ''); return m ? `${+m[3]}/${+m[2]}/${+m[1] + 543}` : ''; };
  const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());
  const words = q => q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (text, ws) => ws.every(w => text.includes(w));
  const note = (text, cls) => el('div', { class: cls || 'note' }, text);
  const can = (...apps) => me.admin || apps.some(a => me.apps.includes(a));

  class Problem extends Error { constructor(msg, status) { super(msg); this.status = status; } }

  async function getJson(url, options) {
    let res;
    try { res = await fetch(url, { cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', ...options }); }
    catch (e) { throw new Problem('เชื่อมต่อไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่', 0); }
    if (!res.ok) throw new Problem('เซิร์ฟเวอร์ไม่รับคำขอ (รหัส ' + res.status + ')', res.status);
    return res.json();
  }

  /* ---------- sign in (Google ID token -> Supabase session) ---------- */
  const hex = buf => Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');

  async function setupGoogle() {
    if (!window.google || !google.accounts) { $('signin-msg').textContent = 'โหลดปุ่ม Google ไม่สำเร็จ ลองรีเฟรชหน้า หรือเปิดใน Safari / Chrome'; return; }
    const nonce = hex(crypto.getRandomValues(new Uint8Array(16)));
    const hashed = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(nonce)));
    google.accounts.id.initialize({ client_id: CFG.googleClientId, nonce: hashed, callback: r => signedIn(r.credential, nonce) });
    google.accounts.id.renderButton($('gbtn'), { theme: 'filled_blue', size: 'large', shape: 'pill', text: 'signin_with', locale: 'th' });
  }

  async function auth(grant, body) {
    const out = await getJson(`${CFG.supabaseUrl}/auth/v1/token?grant_type=${grant}`,
      { method: 'POST', headers: { apikey: CFG.supabaseKey, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    session = { access: out.access_token, refresh: out.refresh_token, expires: Date.now() + (out.expires_in || 3600) * 1000 };
  }

  async function api(path, options = {}) {
    if (!session) throw new Problem('ยังไม่ได้เข้าสู่ระบบ', 401);
    if (Date.now() > session.expires - 60000) await auth('refresh_token', { refresh_token: session.refresh });
    return getJson(CFG.supabaseUrl + path, { ...options,
      headers: { apikey: CFG.supabaseKey, Authorization: 'Bearer ' + session.access, 'Content-Type': 'application/json' } });
  }

  async function pages(path) {
    const rows = [];
    for (let offset = 0; offset < 10000; offset += 1000) {
      const part = await api(`${path}&limit=1000&offset=${offset}`);
      rows.push(...part);
      if (part.length < 1000) break;
    }
    return rows;
  }

  async function signedIn(idToken, nonce) {
    const msg = $('signin-msg');
    msg.textContent = '';
    try {
      await auth('id_token', { provider: 'google', id_token: idToken, nonce });
      const who = await api('/rest/v1/rpc/whoami', { method: 'POST', body: '{}' });
      if (!who.member || !who.member.active) {
        session = null;
        msg.textContent = 'บัญชีนี้ยังไม่ได้รับสิทธิ์ ให้ผู้ดูแลเพิ่มในหลังบ้านของ RentDesk';
        return;
      }
      me = { email: who.email, name: who.member.name || who.email, admin: who.member.role === 'admin',
        apps: who.apps || [], sheets: who.sheets || [] };
    } catch (e) {
      session = null;
      msg.textContent = e.status === 400 ? 'ระบบหลังบ้านยังไม่รับการล็อกอินจากเว็บนี้ (ยังตั้งค่า Google ไม่ครบ)' : e.message;
      return;
    }
    $('who').textContent = me.name;
    $('signin').hidden = true;
    $('nav').hidden = false;
    $('logout').hidden = false;
    $('reload').hidden = false;
    const allowed = { stock: can(...STOCK_APPS), bills: can('invoicemaker', 'paydesk'), pay: can('paydesk') };
    document.querySelectorAll('#nav button').forEach(b => { b.hidden = !allowed[b.dataset.tab]; });
    const first = Object.keys(allowed).find(k => allowed[k]);
    if (first) open(first); else { $('signin').hidden = false; msg.textContent = 'บัญชีนี้ยังไม่ได้รับสิทธิ์ใช้โปรแกรมใด'; }
  }

  async function logout() {
    const access = session && session.access;
    session = me = sheetsToken = null;
    if (window.google) google.accounts.id.disableAutoSelect();
    if (access) {
      try { await fetch(CFG.supabaseUrl + '/auth/v1/logout?scope=local', { method: 'POST', headers: { apikey: CFG.supabaseKey, Authorization: 'Bearer ' + access } }); }
      catch (e) { /* the page is reloaded below, which drops the session either way */ }
    }
    location.reload();
  }

  let current = '';
  function open(tab) {
    current = tab;
    for (const id of ['stock', 'bills', 'pay']) $(id).hidden = id !== tab;
    document.querySelectorAll('#nav button').forEach(b => b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'));
    if (tab === 'stock' && !stockLoaded) stockStart();
    if (tab === 'bills' && !bills) loadBills();
    if (tab === 'pay' && !pay) loadPay();
  }

  /* ---------- stock: read straight from the Google Sheets with the user's own permission ---------- */
  const pasteKey = () => 'rd.sheets.' + me.email;

  function books() {
    const seen = new Map();
    // Stock only: CheckDesk's sheets and BillDesk's fixed stock sheets. PriceDesk and others can hold sheets that are not stock.
    for (const s of me.sheets) if (STOCK_APPS.includes(s.app_id) && SHEET_ID.test(s.spreadsheet_id)) seen.set(s.spreadsheet_id, s.name || '');
    if (!seen.size) {
      let saved = [];
      try { saved = JSON.parse(localStorage.getItem(pasteKey()) || '[]'); } catch (e) { saved = []; }
      for (const id of Array.isArray(saved) ? saved : []) if (SHEET_ID.test(id)) seen.set(id, '');
    }
    return Array.from(seen, ([id, name]) => ({ id, name }));
  }

  function stockStart() {
    const box = $('stock-state');
    box.replaceChildren();
    if (!books().length) {
      const area = el('textarea', { rows: '4', placeholder: 'วางลิงก์ Google Sheets บรรทัดละ 1 ลิงก์' });
      const msg = el('p', { class: 'msg' });
      box.append(el('div', { class: 'card' },
        el('p', null, 'ยังไม่มีชีตที่ร้านส่งให้ วางลิงก์ชีตสต็อกที่นี่ครั้งเดียว (จำไว้ในมือถือเครื่องนี้)'), area,
        el('button', { class: 'btn', type: 'button', on: { click: () => {
          const ids = Array.from(area.value.matchAll(/\/spreadsheets\/d\/([A-Za-z0-9_-]{25,80})/g), m => m[1]);
          if (!ids.length) { msg.textContent = 'ไม่พบลิงก์ Google Sheets'; return; }
          localStorage.setItem(pasteKey(), JSON.stringify(Array.from(new Set(ids))));
          stockStart();
        } } }, 'บันทึก'), msg));
      return;
    }
    if (sheetsToken && Date.now() < sheetsToken.expires) { loadStock(); return; }
    box.append(el('button', { class: 'btn', type: 'button', on: { click: askSheets } }, 'โหลดสต็อกจาก Google Sheets'),
      note('ครั้งแรก Google จะถามสิทธิ์อ่านชีต (อ่านอย่างเดียว)'));
  }

  function askSheets() {
    const fail = text => { stockStart(); $('stock-state').append(note(text, 'card warn')); };
    if (!tokenClient) {
      tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: CFG.googleClientId,
        scope: 'https://www.googleapis.com/auth/spreadsheets.readonly',
        login_hint: me.email,
        callback: r => {
          if (!r.access_token) { fail('ยังไม่ได้อนุญาตให้อ่านชีต'); return; }
          sheetsToken = { access: r.access_token, expires: Date.now() + (Number(r.expires_in) || 3600) * 1000 - 60000 };
          loadStock();
        },
        error_callback: () => fail('หน้าต่าง Google ถูกปิดหรือถูกบล็อก กดอีกครั้ง')
      });
    }
    tokenClient.requestAccessToken(); // must stay inside the tap, or the phone blocks the window
  }

  const sheetsGet = path => getJson('https://sheets.googleapis.com/v4/spreadsheets/' + path,
    { headers: { Authorization: 'Bearer ' + sheetsToken.access } });

  // Finds the header row (the one with "SN"), then takes every row below it that has a serial number.
  function parseTab(values, book, tab) {
    const h = values.slice(0, 10).findIndex(r => r.some(c => String(c).trim().toUpperCase() === 'SN'));
    if (h < 0) return [];
    const heads = values[h].map(c => String(c).trim());
    const snCol = heads.findIndex(c => c.toUpperCase() === 'SN');
    const out = [];
    for (const row of values.slice(h + 1)) {
      const sn = String(row[snCol] || '').trim();
      if (!sn || sn.toUpperCase() === 'SN') continue;
      const f = {};
      heads.forEach((name, i) => { const v = String(row[i] === undefined ? '' : row[i]).trim(); if (name && v && i !== snCol) f[name] = v; });
      delete f.Items;
      out.push({ sn, f, book, tab, text: [sn, sn.replace(/\s/g, ''), tab, ...Object.values(f)].join(' ').toLowerCase() });
    }
    return out;
  }

  async function loadStock() {
    const box = $('stock-state');
    box.replaceChildren(note('กำลังอ่านชีต…'));
    const found = [], problems = [], names = [];
    for (const b of books()) {
      try {
        const meta = await sheetsGet(`${encodeURIComponent(b.id)}?fields=properties.title,sheets.properties(title,hidden)`);
        const label = (b.name || meta.properties.title || '').replace(/^สต็อก\s*/, '');
        const tabs = (meta.sheets || []).map(s => s.properties).filter(p => !p.hidden).map(p => p.title);
        const query = tabs.map(t => 'ranges=' + encodeURIComponent("'" + t.replace(/'/g, "''") + "'")).join('&');
        const data = await sheetsGet(`${encodeURIComponent(b.id)}/values:batchGet?${query}`);
        names.push(label);
        (data.valueRanges || []).forEach((v, i) => found.push(...parseTab(v.values || [], label, tabs[i])));
      } catch (e) {
        if (e.status === 401) sheetsToken = null;
        problems.push((b.name || 'ชีต') + ': ' + (e.status === 403 || e.status === 404
          ? 'บัญชี Google นี้ไม่มีสิทธิ์เปิดชีต ให้เจ้าของแชร์ชีตให้' : e.message));
      }
    }
    devices = found;
    stockLoaded = !problems.length;
    box.replaceChildren(...problems.map(p => note(p, 'card warn')));
    if (problems.length) box.append(el('button', { class: 'btn', type: 'button', on: { click: askSheets } }, 'ลองอีกครั้ง'));
    fill($('f-book'), 'ทุกชีต', names);
    fill($('f-tab'), 'ทุกแท็บ', Array.from(new Set(devices.map(d => d.tab))));
    drawStock();
  }

  function fill(select, all, list) {
    const keep = select.value;
    select.replaceChildren(el('option', { value: '' }, all), ...list.map(n => el('option', { value: n }, n)));
    if (list.includes(keep)) select.value = keep;
  }

  function drawStock() {
    const ws = words($('q').value), book = $('f-book').value, tab = $('f-tab').value;
    const list = devices.filter(d => (!book || d.book === book) && (!tab || d.tab === tab) && hit(d.text, ws));
    const cards = list.slice(0, LIMIT).map(d => {
      const f = d.f, desc = f['Article Description'] || '';
      const rest = Object.entries(f).filter(([k]) => !['Article Description', 'Battery', 'Price'].includes(k));
      return el('div', { class: 'card' },
        el('div', { class: 'row' }, el('span', { class: 'sn' }, d.sn), el('span', { class: 'chip' }, d.tab)),
        el('div', { class: 'name' }, desc),
        el('div', { class: 'row meta' },
          el('span', null, [d.book, f.Battery && 'แบต ' + f.Battery].filter(Boolean).join(' · ')),
          f.Price && el('span', { class: 'money' }, f.Price)),
        ...rest.map(([k, v]) => el('div', { class: 'meta' }, k + ': ' + v)));
    });
    const count = devices.length ? note(`พบ ${list.length.toLocaleString()} เครื่อง` + (list.length > LIMIT ? ` (แสดง ${LIMIT} แรก พิมพ์ค้นหาให้แคบลง)` : '')) : null;
    $('stock-list').replaceChildren(...[count, ...cards].filter(Boolean));
  }

  /* ---------- shared by bills and payments ---------- */
  const itemLines = items => (Array.isArray(items) && items.length)
    ? el('details', null, el('summary', null, `ดูรายการ ${items.length} เครื่อง`),
      ...items.map(i => el('div', { class: 'line' }, el('span', null, [i.s, i.d].filter(Boolean).join(' · ')), el('span', null, i.p ? baht(i.p) : ''))))
    : null;
  const itemText = items => (Array.isArray(items) ? items : []).map(i => `${i.s || ''} ${i.d || ''}`).join(' ');

  /* ---------- bills ---------- */
  async function loadBills() {
    $('bills-list').replaceChildren(note('กำลังโหลด…'));
    try {
      bills = await pages('/rest/v1/billdesk_bills?select=source_key,bill_no,bill_date,shop,issuer,total,pending,lines,status,items'
        + '&order=bill_date.desc,bill_no.desc,source_key');
      drawBills();
    } catch (e) { $('bills-list').replaceChildren(note(e.message, 'card warn')); }
  }

  function drawBills() {
    if (!bills) return;
    const ws = words($('bq').value);
    const list = bills.filter(b => hit(`${b.bill_no} ${b.shop} ${b.issuer} ${itemText(b.items)}`.toLowerCase(), ws));
    const cards = list.slice(0, LIMIT).map(b => el('div', { class: 'card' },
      el('div', { class: 'row' }, el('span', { class: 'name' }, b.shop || '—'), el('span', { class: 'money' }, b.pending ? 'รอราคา' : baht(b.total))),
      el('div', { class: 'row meta' }, el('span', null, [b.bill_no, thDate(b.bill_date), b.issuer, b.lines && b.lines + ' เครื่อง'].filter(Boolean).join(' · ')),
        el('span', { class: 'chip ' + (b.status === 'waiting' ? 'amber' : 'green') }, b.status === 'waiting' ? 'รอลงระบบ' : 'ลงระบบแล้ว')),
      itemLines(b.items)));
    $('bills-list').replaceChildren(...(cards.length ? cards : [note(bills.length ? 'ไม่พบบิลที่ค้นหา' : 'ยังไม่มีบิลในระบบหลังบ้าน บิลจะขึ้นหลัง BillDesk บนคอมส่งขึ้นมา')]));
  }

  /* ---------- payments (PayDesk) ---------- */
  const STATUS = { overdue: ['เกินกำหนด', 'red'], open: ['ค้างจ่าย', 'amber'], partial: ['จ่ายบางส่วน', 'amber'], paid: ['จ่ายครบ', 'green'], pending: ['รอราคา', ''], cancelled: ['ยกเลิก', ''] };

  // Same rule as PayDesk on the computer (status_of in workhub_paydesk.py).
  function money(b) {
    const paid = (b.paydesk_payments || []).filter(p => !p.voided_at).reduce((a, p) => a + Number(p.amount || 0), 0);
    const left = Math.max(Number(b.total || 0) - paid, 0);
    let status = 'open';
    if (b.cancelled) status = 'cancelled';
    else if (b.pending) status = 'pending';
    else if (!left) status = 'paid';
    else if (b.due_date && b.due_date < today()) status = 'overdue';
    else if (paid) status = 'partial';
    return { paid, left: ['cancelled', 'pending', 'paid'].includes(status) ? 0 : left, status };
  }

  async function loadPay() {
    $('pay-sum').replaceChildren();
    $('pay-list').replaceChildren(note('กำลังโหลด…'));
    try {
      const rows = await pages('/rest/v1/paydesk_bills?select=id,bill_no,bill_date,shop,issuer,total,pending,cancelled,due_date,note,items,'
        + 'paydesk_payments(amount,voided_at)&order=bill_date.desc,id');
      pay = rows.map(b => ({ ...b, ...money(b) }));
      drawPay();
    } catch (e) { $('pay-list').replaceChildren(note(e.message, 'card warn')); }
  }

  function drawPay() {
    if (!pay) return;
    const ws = words($('pq').value), all = $('p-all').checked;
    const owed = pay.reduce((a, b) => a + b.left, 0);
    const late = pay.filter(b => b.status === 'overdue').reduce((a, b) => a + b.left, 0);
    $('pay-sum').replaceChildren(el('div', { class: 'sum' },
      el('div', null, 'ค้างรับทั้งหมด', el('b', null, baht(owed))),
      el('div', { class: 'late' }, 'เกินกำหนด', el('b', null, baht(late)))));
    const list = pay.filter(b => (all || b.left > 0 || b.status === 'pending')
      && hit(`${b.bill_no} ${b.shop} ${b.issuer} ${itemText(b.items)}`.toLowerCase(), ws));
    const cards = list.slice(0, LIMIT).map(b => el('div', { class: 'card' },
      el('div', { class: 'row' }, el('span', { class: 'name' }, b.shop || '—'), el('span', { class: 'money' }, b.pending ? 'รอราคา' : baht(b.left || b.total))),
      el('div', { class: 'row meta' }, el('span', null, [b.bill_no, thDate(b.bill_date), b.issuer].filter(Boolean).join(' · ')),
        el('span', { class: 'chip ' + STATUS[b.status][1] }, STATUS[b.status][0])),
      !b.pending && el('div', { class: 'meta' }, `ยอดบิล ${baht(b.total)} · รับแล้ว ${baht(b.paid)}` + (b.due_date && b.left ? ` · ครบกำหนด ${thDate(b.due_date)}` : '')),
      b.note && el('div', { class: 'meta' }, 'หมายเหตุ: ' + b.note),
      itemLines(b.items)));
    $('pay-list').replaceChildren(...(cards.length ? cards : [note('ไม่มีบิลค้าง')]));
  }

  /* ---------- wiring ---------- */
  $('q').addEventListener('input', drawStock);
  $('f-book').addEventListener('change', drawStock);
  $('f-tab').addEventListener('change', drawStock);
  $('bq').addEventListener('input', drawBills);
  $('pq').addEventListener('input', drawPay);
  $('p-all').addEventListener('change', drawPay);
  $('logout').addEventListener('click', logout);
  $('reload').addEventListener('click', () => {
    if (current === 'stock') { stockLoaded = false; if (sheetsToken && Date.now() < sheetsToken.expires) loadStock(); else askSheets(); }
    if (current === 'bills') loadBills();
    if (current === 'pay') loadPay();
  });
  document.querySelectorAll('#nav button').forEach(b => b.addEventListener('click', () => open(b.dataset.tab)));
  setupGoogle();
})();
