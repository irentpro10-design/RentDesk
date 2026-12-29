/* RentDesk on the phone. It writes the stock Sheets in two ways: the Found cell of one row from the search list, and
   whatever CheckDesk (checkdesk/, the same code as on the computer) saves when a device is added or changed.
   It also stores device photos in the back office. Bills and payments are view only.
   Sign-in tokens stay in memory, never in browser storage. All data is put on the page with textContent. */
(() => {
  'use strict';
  if (window.top !== window.self) return; // never run inside someone else's frame

  const CFG = window.RD_CONFIG;
  const $ = id => document.getElementById(id);
  const LIMIT = 100;
  const STOCK_APPS = ['renting', 'invoicemaker'];
  // The tabs where CheckDesk lets a device be ticked (TAB_CFG in apps/renting/app/app.js). Sold and waiting tabs are not in it.
  const CHECK_TABS = ['thai model', 'th/a,zp/a model', 'foreign model', 'foriegn(ch/a,ll/a...etc) model', 'mismatch colour',
    'problem phone', 'broken phone', 'visible scratches', 'not for sale', 'รอเช็ค iphone 13'];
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
    const text = await res.text();
    return text ? JSON.parse(text) : null;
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
      headers: { apikey: CFG.supabaseKey, Authorization: 'Bearer ' + session.access, 'Content-Type': 'application/json', ...options.headers } });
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
    const allowed = { stock: can(...STOCK_APPS), bills: can('invoicemaker', 'paydesk'), pay: can('paydesk'), manage: can('renting') };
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
    for (const id of ['stock', 'bills', 'pay', 'manage']) $(id).hidden = id !== tab;
    document.querySelectorAll('#nav button').forEach(b => b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'));
    if (tab === 'stock' && !stockLoaded) stockStart();
    if (tab === 'manage') manageStart();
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
      note(can('renting') ? 'ครั้งแรก Google จะถามสิทธิ์อ่านและแก้ไขชีต' : 'ครั้งแรก Google จะถามสิทธิ์อ่านชีต (อ่านอย่างเดียว)'));
  }

  let afterSheets = null; // what to do once Google has answered
  function askSheets(then) {
    afterSheets = typeof then === 'function' ? then : loadStock;
    const fail = text => {
      if (current === 'manage') { manageStart(); $('manage-state').append(note(text, 'card warn')); }
      else { stockStart(); $('stock-state').append(note(text, 'card warn')); }
    };
    if (!tokenClient) {
      // Edit permission only for people who may tick devices in CheckDesk; everyone else stays read only.
      const scope = 'https://www.googleapis.com/auth/spreadsheets' + (can('renting') ? '' : '.readonly');
      tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: CFG.googleClientId,
        scope,
        login_hint: me.email,
        callback: r => {
          if (!r.access_token || !google.accounts.oauth2.hasGrantedAllScopes(r, scope)) { fail('ยังไม่ได้อนุญาตให้ใช้ชีต'); return; }
          sheetsToken = { access: r.access_token, expires: Date.now() + (Number(r.expires_in) || 3600) * 1000 - 60000 };
          afterSheets();
        },
        error_callback: () => fail('หน้าต่าง Google ถูกปิดหรือถูกบล็อก กดอีกครั้ง')
      });
    }
    tokenClient.requestAccessToken(); // must stay inside the tap, or the phone blocks the window
  }

  const sheetsCall = (path, options = {}) => getJson('https://sheets.googleapis.com/v4/spreadsheets/' + path,
    { ...options, headers: { Authorization: 'Bearer ' + sheetsToken.access, ...(options.body ? { 'Content-Type': 'application/json' } : {}) } });

  // Finds the header row (the one with "SN"), then takes every row below it that has a serial number.
  function parseTab(values, book, tab, sheetId) {
    const h = values.slice(0, 10).findIndex(r => r.some(c => String(c).trim().toUpperCase() === 'SN'));
    if (h < 0) return [];
    const heads = values[h].map(c => String(c).trim());
    const snCol = heads.findIndex(c => c.toUpperCase() === 'SN');
    const foundCol = heads.findIndex(c => c.toLowerCase() === 'found');
    const checkable = foundCol >= 0 && CHECK_TABS.includes(tab.trim().toLowerCase());
    const out = [];
    for (const [n, row] of values.slice(h + 1).entries()) {
      const sn = String(row[snCol] || '').trim();
      if (!sn || sn.toUpperCase() === 'SN') continue;
      const f = {};
      heads.forEach((name, i) => { const v = String(row[i] === undefined ? '' : row[i]).trim(); if (name && v && i !== snCol) f[name] = v; });
      delete f.Items;
      const mark = foundCol >= 0 ? String(row[foundCol] || '').trim() : '';
      if (foundCol >= 0) delete f[heads[foundCol]];
      out.push({ sn, f, book, tab, mark, check: checkable && { id: sheetId, snCol, foundCol, headRow: h + 1, row: h + n + 2 },
        text: [sn, sn.replace(/\s/g, ''), RD_SCAN.norm(sn), tab, ...Object.values(f)].join(' ').toLowerCase() });
    }
    return out;
  }

  async function loadStock() {
    const box = $('stock-state');
    box.replaceChildren(note('กำลังอ่านชีต…'));
    const found = [], problems = [], names = [];
    for (const b of books()) {
      try {
        const meta = await sheetsCall(`${encodeURIComponent(b.id)}?fields=properties.title,sheets.properties(title,hidden)`);
        const label = (b.name || meta.properties.title || '').replace(/^สต็อก\s*/, '');
        const tabs = (meta.sheets || []).map(s => s.properties).filter(p => !p.hidden).map(p => p.title);
        const query = tabs.map(t => 'ranges=' + encodeURIComponent("'" + t.replace(/'/g, "''") + "'")).join('&');
        const data = await sheetsCall(`${encodeURIComponent(b.id)}/values:batchGet?${query}`);
        names.push(label);
        (data.valueRanges || []).forEach((v, i) => found.push(...parseTab(v.values || [], label, tabs[i], b.id)));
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

  const colName = i => (i >= 26 ? colName(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
  const quoted = tab => "'" + tab.replace(/'/g, "''") + "'";
  // Same text as CheckDesk writes: "✓ dd/MM HH:mm". An empty cell means not found yet.
  function stamp() {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date()).map(x => [x.type, x.value]));
    return `✓ ${p.day}/${p.month} ${p.hour}:${p.minute}`;
  }

  async function setFound(d, found) {
    if (d.busy || found === Boolean(d.mark)) return;
    if (!found && !window.confirm(`เปลี่ยน ${d.sn} เป็น "ไม่เจอ" ? เครื่องหมาย ${d.mark} จะถูกลบ`)) return;
    if (!sheetsToken || Date.now() >= sheetsToken.expires) { askSheets(); return; } // tap again once the list is back
    d.busy = true; d.problem = ''; drawStock();
    const c = d.check, base = encodeURIComponent(c.id) + '/values';
    let stale = false;
    try {
      // Rows move when someone edits the Sheet: read the row again and make sure it is still this device.
      const query = [c.headRow, c.row].map(r => 'ranges=' + encodeURIComponent(`${quoted(d.tab)}!${r}:${r}`)).join('&');
      const [head, row] = (await sheetsCall(`${base}:batchGet?${query}`)).valueRanges.map(v => (v.values && v.values[0]) || []);
      const cell = (r, i) => String(r[i] === undefined ? '' : r[i]).trim().toLowerCase();
      if (cell(head, c.snCol) !== 'sn' || cell(head, c.foundCol) !== 'found' || cell(row, c.snCol) !== d.sn.toLowerCase()) {
        stale = true;
      } else {
        const value = found ? stamp() : '';
        await sheetsCall(`${base}/${encodeURIComponent(`${quoted(d.tab)}!${colName(c.foundCol)}${c.row}`)}?valueInputOption=RAW`,
          { method: 'PUT', body: JSON.stringify({ values: [[value]] }) });
        d.mark = value;
        record(d, found);
      }
    } catch (e) {
      if (e.status === 401) sheetsToken = null;
      d.problem = e.status === 403 ? 'บันทึกไม่ได้: บัญชี Google นี้ไม่มีสิทธิ์แก้ชีต' : 'บันทึกไม่ได้: ' + e.message;
    }
    d.busy = false;
    if (stale) {
      await loadStock();
      $('stock-state').append(note('แถวในชีตถูกย้ายหรือแก้ไป โหลดใหม่แล้ว กรุณากดอีกครั้ง', 'card warn'));
    } else drawStock();
  }

  // History for the admin, as the computer does for Sheet writes. No serial numbers in it.
  function history(detail, count) {
    api('/rest/v1/activity', { method: 'POST', body: JSON.stringify({ email: me.email, app_id: 'renting', action: 'sheet:write',
      detail: detail.slice(0, 500), devices: count }) })
      .catch(() => { /* the Sheet is already saved; a missing history line must not undo that */ });
  }
  const record = (d, found) => history(`${d.book} · ${d.tab} (มือถือ: ${found ? 'เจอ' : 'ไม่เจอ'})`, 1);

  function foundButtons(d) {
    const button = (found, label) => el('button', { type: 'button', class: found ? 'yes' : 'no', 'aria-pressed': String(found === Boolean(d.mark)),
      disabled: d.busy ? '' : null, on: { click: () => setFound(d, found) } }, label);
    return el('div', { class: 'found' }, button(true, '✓ เจอ'), button(false, '✗ ไม่เจอ'));
  }

  function fill(select, all, list) {
    const keep = select.value;
    select.replaceChildren(el('option', { value: '' }, all), ...list.map(n => el('option', { value: n }, n)));
    if (list.includes(keep)) select.value = keep;
  }

  function drawStock() {
    const ws = words($('q').value), book = $('f-book').value, tab = $('f-tab').value, state = $('f-found').value;
    const list = devices.filter(d => (!book || d.book === book) && (!tab || d.tab === tab) && hit(d.text, ws)
      && (!state || (d.check && (state === 'yes') === Boolean(d.mark))));
    const cards = list.slice(0, LIMIT).map(d => {
      const f = d.f, desc = f['Article Description'] || '';
      const rest = Object.entries(f).filter(([k]) => !['Article Description', 'Battery', 'Price'].includes(k));
      return el('div', { class: 'card' },
        el('div', { class: 'row' }, el('span', { class: 'sn' }, d.sn), el('span', { class: 'chip' }, d.tab)),
        el('div', { class: 'name' }, desc),
        el('div', { class: 'row meta' },
          el('span', null, [d.book, f.Battery && 'แบต ' + f.Battery].filter(Boolean).join(' · ')),
          f.Price && el('span', { class: 'money' }, f.Price)),
        ...rest.map(([k, v]) => el('div', { class: 'meta' }, k + ': ' + v)),
        d.mark && el('div', { class: 'meta ok' }, 'เจอแล้ว ' + d.mark.replace(/^✓\s*/, '')),
        d.check && can('renting') && foundButtons(d),
        (can('renting') || CFG.photos) && el('div', { class: 'actions' },
          can('renting') && el('button', { type: 'button', on: { click: () => manage(d.sn) } }, 'แก้ไข'),
          CFG.photos && el('button', { type: 'button', on: { click: () => photos(d) } }, '📷 รูป')),
        d.busy && el('div', { class: 'meta' }, 'กำลังบันทึก…'),
        d.problem && el('div', { class: 'msg' }, d.problem));
    });
    const count = devices.length ? note(`พบ ${list.length.toLocaleString()} เครื่อง` + (list.length > LIMIT ? ` (แสดง ${LIMIT} แรก พิมพ์ค้นหาให้แคบลง)` : '')) : null;
    // A serial number that is nowhere in the stock can be added from here.
    const typed = RD_SCAN.norm($('q').value);
    const add = can('renting') && devices.length && !list.length && ws.length === 1 && RD_SCAN.candidates($('q').value).length
      && !devices.some(d => RD_SCAN.norm(d.sn) === typed)
      && el('button', { class: 'btn', type: 'button', on: { click: () => manage(typed, true) } }, `เพิ่มเครื่องใหม่ SN ${typed}`);
    $('stock-list').replaceChildren(...[count, add, ...cards].filter(Boolean));
  }

  /* ---------- scan a serial number from a photo ---------- */
  function panel(title, ...kids) {
    const box = $('panel');
    box.replaceChildren(el('div', { class: 'row' }, el('b', null, title),
      el('button', { type: 'button', class: 'x', on: { click: () => box.close() } }, 'ปิด')), ...kids.filter(Boolean));
    if (!box.open) box.showModal();
  }

  // Two buttons: the camera, or a photo already on the phone.
  function pickPhoto(onFile) {
    const choose = (label, camera) => el('label', { class: 'btn' }, label, el('input', { type: 'file', accept: 'image/*', class: 'file',
      capture: camera ? 'environment' : null, on: { change: e => { const file = e.target.files[0]; e.target.value = ''; if (file) onFile(file); } } }));
    return el('div', { class: 'picks' }, choose('ถ่ายรูป', true), choose('เลือกรูปในเครื่อง', false));
  }

  function scan() {
    const status = el('div', { class: 'note' }, 'ถ่ายใกล้ ๆ ให้บรรทัด Serial ชัด (หลังเครื่อง หรือ ตั้งค่า > ทั่วไป > เกี่ยวกับ)');
    const results = el('div');
    const useSerial = sn => { $('panel').close(); $('q').value = sn; drawStock(); };
    const choice = sn => {
      const known = devices.find(d => RD_SCAN.norm(d.sn) === sn);
      const what = !devices.length ? 'ยังไม่ได้โหลดสต็อก' : known ? 'อยู่ในสต็อก: ' + (known.f['Article Description'] || known.tab) : 'ไม่พบในสต็อก';
      return el('button', { type: 'button', class: 'pick', on: { click: () => useSerial(sn) } }, el('span', { class: 'sn' }, sn), el('span', { class: 'meta' }, what));
    };
    const typed = value => {
      const box = el('input', { type: 'search', value, placeholder: 'แก้หรือพิมพ์ Serial เอง', autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false' });
      return el('div', null, box, el('button', { type: 'button', class: 'btn', on: { click: () => { const sn = RD_SCAN.norm(box.value); if (sn) useSerial(sn); } } }, 'ค้นหาเลขนี้'));
    };
    let busy = false;
    panel('สแกน Serial', pickPhoto(async file => {
      if (busy) return;
      busy = true;
      results.replaceChildren();
      status.textContent = 'กำลังอ่านรูป… ครั้งแรกต้องโหลดตัวอ่านประมาณ 7 MB';
      try {
        const list = await RD_SCAN.read(file, p => { status.textContent = `กำลังอ่านตัวอักษร ${Math.round(p * 100)}%`; });
        status.textContent = list.length ? 'เทียบกับเครื่องจริง แล้วแตะเลขที่ถูก' : 'อ่านเลข Serial ไม่ได้ ลองถ่ายใกล้ขึ้น หรือพิมพ์เอง';
        results.replaceChildren(...list.map(choice), typed(list[0] || ''));
      } catch (e) {
        status.textContent = e.message || 'อ่านรูปไม่ได้';
        results.replaceChildren(typed(''));
      }
      busy = false;
    }), status, results);
  }

  /* ---------- device photos, kept in the back office; the server decides who may see and add them ---------- */
  const photoProblem = e => ({ 401: 'บัญชีนี้ไม่มีสิทธิ์', 403: 'บัญชีนี้ไม่มีสิทธิ์', 409: 'เครื่องนี้มีรูปครบ 8 รูปแล้ว',
    429: 'อัปรูปถี่เกินไป รอ 1 นาที', 507: 'พื้นที่เก็บรูปเต็ม ลบรูปเก่าก่อน' }[e.status] || e.message || 'ทำรายการไม่สำเร็จ');

  function photos(d) {
    const sn = RD_SCAN.norm(d.sn);
    const status = el('div', { class: 'note' }, 'กำลังโหลดรูป…');
    const grid = el('div', { class: 'photos' });
    const load = async () => {
      try {
        const rows = await api(`/rest/v1/device_photos?select=id,image,created_by,created_at&sn=eq.${encodeURIComponent(sn)}&order=created_at`);
        grid.replaceChildren(...rows.filter(r => /^[A-Za-z0-9+/]+={0,2}$/.test(r.image)).map(figure));
        status.textContent = rows.length ? `${rows.length} รูป` : 'ยังไม่มีรูปของเครื่องนี้';
      } catch (e) { status.textContent = photoProblem(e); }
    };
    const figure = r => el('figure', null,
      el('img', { src: 'data:image/jpeg;base64,' + r.image, alt: 'รูปเครื่อง ' + d.sn }),
      el('figcaption', { class: 'meta' }, thDate(r.created_at)),
      (me.admin || (can('renting') && r.created_by === me.email.toLowerCase())) && el('button', { type: 'button', on: { click: async () => {
        if (!window.confirm('ลบรูปนี้?')) return;
        try { await api(`/rest/v1/device_photos?id=eq.${encodeURIComponent(r.id)}`, { method: 'DELETE' }); await load(); }
        catch (e) { status.textContent = photoProblem(e); }
      } } }, 'ลบ'));
    panel('รูปเครื่อง ' + d.sn, can('renting') && pickPhoto(async file => {
      status.textContent = 'กำลังอัปรูป…';
      try {
        await api('/rest/v1/device_photos', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ sn, image: await RD_SCAN.shrink(file) }) });
        await load();
      } catch (e) { status.textContent = photoProblem(e); }
    }), status, grid);
    load();
  }

  /* ---------- add and edit: CheckDesk itself runs in a frame and asks this page for the Sheets ---------- */
  // CheckDesk's own Sheets under the names it uses on the computer; the search page's list when none was shared with it.
  function managedSheets() {
    const own = me.sheets.filter(s => s.app_id === 'renting' && SHEET_ID.test(s.spreadsheet_id))
      .map(s => ({ slot: s.slot, name: s.name || s.slot, id: s.spreadsheet_id, tab: s.tab || '' }));
    return own.length ? own : books().map((b, i) => ({ slot: 'sheet' + (i + 1), name: b.name || 'ชีต ' + (i + 1), id: b.id, tab: '' }));
  }

  const sheetsLive = () => Boolean(sheetsToken) && Date.now() < sheetsToken.expires;
  const refuse = (code, message) => { throw { code, message }; };

  // The requests CheckDesk makes to RentDesk on the computer, answered here. Text in, text out.
  async function bridgeCall(path, bodyText) {
    if (!me || !can('renting')) refuse('forbidden', 'บัญชีนี้ไม่มีสิทธิ์ CheckDesk');
    const reply = v => JSON.stringify(v);
    if (path === '/api/backoffice') return reply({ on: false });
    if (path === '/api/events') return reply({});
    const sheets = managedSheets();
    if (path === '/api/sheets/app/renting') {
      return reply({ slots: sheets.map(s => ({ slot: s.slot, name: s.name, key: 'renting/' + s.slot, extra: false,
        connection: { sheet: s.id, tab: s.tab, state: 'ok', problem: '' } })) });
    }
    const op = /^\/api\/sheets\/use\/renting\/(get|values|update)$/.exec(path);
    const body = JSON.parse(bodyText) || {};
    const sheet = op && sheets.find(s => s.id === body.sheet);
    if (!sheet) refuse('forbidden', 'ทำจากมือถือไม่ได้ ใช้บนคอม');
    if (!sheetsLive()) { if (current === 'manage') manageStart(); refuse('needs_reauth', 'การเชื่อม Google หมดอายุ'); }
    const base = encodeURIComponent(sheet.id);
    try {
      if (op[1] === 'get') {
        const query = new URLSearchParams();
        for (const range of body.ranges || []) query.append('ranges', range);
        if (body.fields) query.set('fields', body.fields);
        return reply(await sheetsCall(base + '?' + query));
      }
      if (op[1] === 'values') return reply(await sheetsCall(`${base}/values/${encodeURIComponent(body.range)}`));
      const out = await sheetsCall(base + ':batchUpdate', { method: 'POST', body: JSON.stringify({ requests: body.requests }) });
      stockLoaded = false; // the search page reads the Sheet again next time
      history(`${sheet.name} (มือถือ: แก้ชีต ${body.requests.length} คำสั่ง)`, 0);
      return reply(out);
    } catch (e) {
      if (e.status === 401) { sheetsToken = null; if (current === 'manage') manageStart(); }
      return refuse({ 401: 'needs_reauth', 403: 'forbidden', 404: 'not_found', 429: 'rate_limited' }[e.status] || 'upstream_error', e.message);
    }
  }

  function fitManage() {
    const box = $('manage');
    box.style.top = document.querySelector('header').offsetHeight + 'px';
    box.style.bottom = $('nav').offsetHeight + 'px';
  }

  function manageStart() {
    const state = $('manage-state'), frame = $('cd');
    state.replaceChildren();
    fitManage();
    if (!managedSheets().length) { state.append(note('ยังไม่มีชีต วางลิงก์ชีตที่หน้า "ค้นหาเครื่อง" ก่อน', 'card warn')); return; }
    if (!sheetsLive()) {
      state.append(el('button', { class: 'btn', type: 'button', on: { click: () => askSheets(() => {
        const loaded = Boolean(frame.getAttribute('src'));
        manageStart();
        if (loaded) frame.contentWindow.dispatchEvent(new frame.contentWindow.Event('workhub-sheets'));
      }) } }, 'เข้าสู่ระบบ Google'), note('ต้องเชื่อม Google Sheets ก่อนแก้ไขหรือเพิ่มเครื่อง'));
      return;
    }
    if (!frame.getAttribute('src')) {
      window.RD_BRIDGE = Object.freeze({ call: bridgeCall, settings: () => open('stock') });
      frame.setAttribute('src', 'checkdesk/index.html');
    }
    frame.hidden = false;
  }

  // Shows one serial number in CheckDesk, or opens its new-device form with that number filled in.
  async function manage(sn, isNew) {
    open('manage');
    const frame = $('cd'), until = Date.now() + 60000;
    while (current === 'manage' && Date.now() < until) {
      const doc = frame.getAttribute('src') && frame.contentDocument;
      const sync = doc && doc.getElementById('sync-t');
      if (sync && sync.textContent.includes('ข้อมูลล่าสุด')) {
        const fill = (field, value) => { field.value = value; field.dispatchEvent(new frame.contentWindow.Event('input', { bubbles: true })); };
        if (doc.getElementById('modal-root').firstChild) return; // a form is already open: leave it alone
        if (!isNew) {
          fill(doc.getElementById('q'), sn);
          await new Promise(r => setTimeout(r, 300)); // CheckDesk waits a moment before it filters
          doc.getElementById('list').scrollIntoView();
          return;
        }
        doc.getElementById('add').click();
        const field = doc.getElementById('f-sn');
        if (field) fill(field, sn);
        return;
      }
      await new Promise(r => setTimeout(r, 300));
    }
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
  $('f-found').addEventListener('change', drawStock);
  $('bq').addEventListener('input', drawBills);
  $('pq').addEventListener('input', drawPay);
  $('p-all').addEventListener('change', drawPay);
  $('logout').addEventListener('click', logout);
  $('scan').addEventListener('click', scan);
  addEventListener('resize', () => { if (current === 'manage') fitManage(); });
  $('reload').addEventListener('click', () => {
    if (current === 'manage') { const doc = $('cd').contentDocument; if (sheetsLive() && doc && doc.getElementById('reload')) doc.getElementById('reload').click(); else manageStart(); }
    if (current === 'stock') { stockLoaded = false; if (sheetsToken && Date.now() < sheetsToken.expires) loadStock(); else askSheets(); }
    if (current === 'bills') loadBills();
    if (current === 'pay') loadPay();
  });
  document.querySelectorAll('#nav button').forEach(b => b.addEventListener('click', () => open(b.dataset.tab)));
  setupGoogle();
})();
