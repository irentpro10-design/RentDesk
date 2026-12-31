/* RentDesk on the phone. It writes the stock Sheets in two ways: the Found cell of one row from the search list, and
   whatever CheckDesk (checkdesk/, the same code as on the computer) saves when a device is added or changed.
   It also stores device photos in the back office. Bills and payments are view only.
   Sign-in tokens stay in memory, never in browser storage. All data is put on the page with textContent. */
(() => {
  'use strict';
  if (window.top !== window.self) return; // never run inside someone else's frame

  const CFG = window.RD_CONFIG;
  if (CFG.siteUrl && location.hostname.endsWith('.github.io')) { location.replace(CFG.siteUrl + location.search); return; }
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
    google.accounts.id.initialize({ client_id: CFG.googleClientId, nonce: hashed, auto_select: true, callback: r => signedIn(r.credential, nonce) });
    drawGoogle();
    google.accounts.id.prompt(); // not offered on iPhone browsers: the button stays the way in there
  }

  // On a host with server functions the long-lived token is kept in a cookie this page cannot read.
  const server = (method, body, headers) => getJson(CFG.sessionPath, { method, credentials: 'same-origin', referrerPolicy: 'same-origin',
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body && JSON.stringify(body) });

  async function auth(grant, body) {
    const out = CFG.sessionPath
      ? await (grant === 'id_token' ? server('POST', { id_token: body.id_token, nonce: body.nonce }) : server('PUT'))
      : await getJson(`${CFG.supabaseUrl}/auth/v1/token?grant_type=${grant}`,
        { method: 'POST', headers: { apikey: CFG.supabaseKey, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    session = { access: out.access_token, refresh: out.refresh_token, expires: Date.now() + (out.expires_in || 3600) * 1000 };
  }

  let refreshing = null; // one renewal at a time: each one replaces the token
  const renew = () => refreshing || (refreshing = auth('refresh_token', { refresh_token: session && session.refresh }).finally(() => { refreshing = null; }));

  async function api(path, options = {}) {
    if (!session) throw new Problem('ยังไม่ได้เข้าสู่ระบบ', 401);
    if (Date.now() > session.expires - 60000) await renew();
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

  /* ---------- the sign-in screen ---------- */
  let loginMode = 'login';
  const LOGIN = { login: ['เข้าสู่ระบบพนักงาน', 'ใช้บัญชี RentDesk ของคุณ', 'signin_with'],
    register: ['พนักงานใหม่', 'สมัครด้วย Google แล้วรอแอดมินให้สิทธิ์', 'signup_with'] };
  const APPS = [['renting', 'CheckDesk'], ['invoicemaker', 'BillDesk'], ['paydesk', 'PayDesk'], ['pricelist', 'PriceDesk']];
  const staffCode = n => 'RD' + String(n).padStart(4, '0');
  const rights = (admin, apps) => (admin ? ['แอดมิน'] : APPS.filter(([id]) => apps.includes(id)).map(a => a[1]));

  function drawGoogle() {
    if (!window.google || !google.accounts) return;
    const box = $('gbtn');
    box.replaceChildren();
    google.accounts.id.renderButton(box, { theme: 'outline', size: 'large', shape: 'rectangular', logo_alignment: 'center',
      text: LOGIN[loginMode][2], width: Math.min(400, Math.max(220, box.clientWidth)), locale: 'th' });
  }

  function setMode(mode) {
    loginMode = mode;
    [$('login-title').textContent, $('login-sub').textContent] = LOGIN[mode];
    document.querySelectorAll('#login-tabs button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
    $('pw-login').hidden = !(CFG.shopAccount && mode === 'login');
    $('signin-state').hidden = true;
    $('signin-entry').hidden = false;
    $('signin-msg').textContent = '';
    drawGoogle();
  }

  // Setting a password needs a session; a forgotten one is replaced after signing in with Google.
  function passwordForm() {
    const field = label => el('input', { type: 'password', autocomplete: 'new-password', maxlength: '72', placeholder: label, 'aria-label': label });
    const a = field('รหัสผ่านใหม่ (10 ตัวขึ้นไป)'), b = field('พิมพ์รหัสผ่านอีกครั้ง'), out = el('p', { class: 'msg', role: 'alert' });
    const save = el('button', { type: 'submit', class: 'btn solid' }, 'ตั้งรหัสผ่าน');
    return el('form', { class: 'pw-set', on: { submit: async ev => {
      ev.preventDefault();
      out.className = 'msg';
      if (a.value.length < 10 || new TextEncoder().encode(a.value).length > 72) { out.textContent = 'รหัสผ่านต้องยาว 10 ตัวขึ้นไป'; return; }
      if (a.value !== b.value) { out.textContent = 'รหัสผ่านสองช่องไม่ตรงกัน'; return; }
      save.disabled = true;
      try {
        await api('/auth/v1/user', { method: 'PUT', body: JSON.stringify({ password: a.value }) });
        a.value = b.value = '';
        out.className = 'meta ok';
        out.textContent = 'ตั้งรหัสผ่านแล้ว';
      } catch (e) { out.textContent = e.status === 422 ? 'ใช้รหัสผ่านนี้ไม่ได้ ลองรหัสอื่น' : 'ตั้งไม่สำเร็จ ออกจากระบบ เข้าด้วย Google แล้วลองใหม่'; }
      save.disabled = false;
    } } }, a, b, save, out);
  }

  function showWaiting(who) {
    const no = who.member.staff_no;
    $('signin-entry').hidden = true;
    $('signin-state').hidden = false;
    $('signin-state').replaceChildren(...[
      no ? el('p', { class: 'login-sub' }, 'รหัสพนักงานของคุณ') : null,
      no ? el('div', { class: 'code-badge' }, staffCode(no)) : null,
      el('p', null, who.email),
      el('p', { class: 'login-sub' }, 'ยังไม่มีสิทธิ์ใช้งาน รอแอดมินให้สิทธิ์'),
      CFG.shopAccount && no ? passwordForm() : null,
      el('button', { type: 'button', class: 'link', on: { click: logout } }, 'ออกจากระบบ')].filter(Boolean));
  }

  async function signedIn(idToken, nonce) {
    const msg = $('signin-msg');
    msg.textContent = '';
    try {
      if (idToken) await auth('id_token', { provider: 'google', id_token: idToken, nonce });
      let who = await api('/rest/v1/rpc/whoami', { method: 'POST', body: '{}' });
      if (!who.member && CFG.staff && loginMode === 'register') { // the only thing a new person can write: their own request
        await api('/rest/v1/rpc/register_staff', { method: 'POST', body: '{}' });
        who = await api('/rest/v1/rpc/whoami', { method: 'POST', body: '{}' });
      }
      if (!who.member) {
        session = null;
        msg.textContent = CFG.staff ? 'บัญชีนี้ยังไม่ได้สมัคร เลือก “สมัครใช้งาน” ด้านบน' : 'บัญชีนี้ยังไม่ได้รับสิทธิ์ ให้ผู้ดูแลเพิ่มในหลังบ้านของ RentDesk';
        return;
      }
      const admin = who.member.role === 'admin', apps = who.apps || [];
      if (!who.member.active || !(admin || apps.some(a => a !== 'pricelist'))) { showWaiting(who); return; }
      me = { email: who.email, name: who.member.name || who.email, admin, apps, sheets: who.sheets || [], no: who.member.staff_no };
    } catch (e) {
      session = null;
      msg.textContent = e.status === 400 ? 'ระบบหลังบ้านยังไม่รับการล็อกอินจากเว็บนี้ (ยังตั้งค่า Google ไม่ครบ)' : e.message;
      return;
    }
    $('who').textContent = me.name;
    for (const k of Object.keys(localStorage)) if (k.startsWith('rd.stock.') && k !== cacheKey()) localStorage.removeItem(k);
    $('signin').hidden = true;
    document.body.classList.remove('signed-out');
    $('account').hidden = !(CFG.staff || CFG.shopAccount);
    if (CFG.shopAccount) sheetsToken = { access: '', expires: Infinity };
    $('nav').hidden = false;
    $('logout').hidden = false;
    $('reload').hidden = false;
    const allowed = { stock: can(...STOCK_APPS), finds: can(...STOCK_APPS), bills: can('invoicemaker', 'paydesk'), pay: can('paydesk'), manage: can('renting') };
    document.querySelectorAll('#nav button').forEach(b => { b.hidden = !allowed[b.dataset.tab]; });
    open(Object.keys(allowed).find(k => allowed[k]));
    // a link from the Sheet: ?photos=SERIAL opens that device's photos once signed in
    const wanted = new URLSearchParams(location.search).get('photos') || '';
    if (CFG.photos && allowed.stock && /^[A-Z0-9]{6,20}$/.test(wanted)) {
      window.history.replaceState(null, '', location.pathname);
      photos({ sn: wanted });
    }
  }

  /* ---------- my account, and the employee list for administrators ---------- */
  function accountPanel() {
    panel('บัญชีของฉัน',
      me.no ? el('div', { class: 'code-badge' }, staffCode(me.no)) : null,
      el('p', { class: 'meta' }, me.email),
      el('p', { class: 'meta' }, 'สิทธิ์: ' + (rights(me.admin, me.apps).join(' · ') || 'ยังไม่มี')),
      CFG.shopAccount ? passwordForm() : null,
      CFG.staff && me.admin ? el('button', { type: 'button', class: 'btn solid', on: { click: () => { $('panel').close(); open('staff'); } } }, 'ข้อมูลพนักงาน') : null);
  }

  let staff = null;
  // Who sees what is decided by the database: these rows come back only to an administrator.
  async function loadStaff() {
    const title = () => el('h1', null, 'พนักงาน');
    $('staff-view').replaceChildren(title(), note('กำลังโหลด…'));
    try {
      const [members, access] = await Promise.all([pages('/rest/v1/members?select=staff_no,email,name,role,active&order=staff_no'),
        pages('/rest/v1/app_access?select=email,app_id&order=email,app_id')]);
      staff = members.map(m => ({ ...m, apps: access.filter(a => a.email === m.email).map(a => a.app_id) }));
      $('staff-view').replaceChildren(title(), ...staff.map(p => {
        const has = p.active ? rights(p.role === 'admin', p.apps) : [];
        return el('button', { type: 'button', class: 'card list', on: { click: () => editStaff(p) } },
          el('div', { class: 'row' }, el('span', { class: 'name' }, staffCode(p.staff_no)),
            el('span', { class: has.length ? 'chip' : 'chip wait' }, has.join(' · ') || 'ยังไม่มีสิทธิ์')),
          el('div', { class: 'meta' }, p.email));
      }));
    } catch (e) { $('staff-view').replaceChildren(title(), note(e.message, 'card warn')); }
  }

  function editStaff(p) {
    const self = p.email === me.email, out = el('p', { class: 'msg', role: 'alert' });
    const boxes = [['admin', 'แอดมิน (ทุกอย่าง)'], ...APPS].map(([id, label]) => {
      const box = el('input', { type: 'checkbox', value: id });
      box.checked = p.active && (id === 'admin' ? p.role === 'admin' : p.apps.includes(id));
      box.disabled = self && id === 'admin';
      return { box, row: el('label', { class: 'check' }, box, label) };
    });
    const call = async (name, args) => {
      try { await api('/rest/v1/rpc/' + name, { method: 'POST', body: JSON.stringify(args) }); $('panel').close(); loadStaff(); }
      catch (e) { out.textContent = 'ทำไม่สำเร็จ ' + e.message; }
    };
    let sure = false;
    const remove = el('button', { type: 'button', class: 'link danger', on: { click: () => {
      if (!sure) { sure = true; remove.textContent = 'แตะอีกครั้งเพื่อลบ ' + staffCode(p.staff_no); return; }
      call('remove_member', { p_email: p.email });
    } } }, 'ลบพนักงานคนนี้');
    panel(staffCode(p.staff_no), el('p', { class: 'meta' }, p.email), ...boxes.map(b => b.row),
      el('button', { type: 'button', class: 'btn solid', on: { click: () => {
        const picked = boxes.filter(b => b.box.checked).map(b => b.box.value);
        const admin = picked.includes('admin'), apps = picked.filter(x => x !== 'admin');
        call('save_member', { p_email: p.email, p_name: p.name, p_role: admin ? 'admin' : 'staff', p_active: admin || apps.length > 0, p_apps: apps });
      } } }, 'บันทึกสิทธิ์'),
      self ? null : remove, out);
  }

  async function logout() {
    const access = session && session.access;
    if (me) localStorage.removeItem(cacheKey());
    session = me = sheetsToken = null;
    if (window.google) google.accounts.id.disableAutoSelect();
    try {
      if (CFG.sessionPath) await server('DELETE', null, access ? { Authorization: 'Bearer ' + access } : {});
      else if (access) await fetch(CFG.supabaseUrl + '/auth/v1/logout?scope=local', { method: 'POST', headers: { apikey: CFG.supabaseKey, Authorization: 'Bearer ' + access } });
    } catch (e) { /* the page is reloaded below, which drops the session either way */ }
    location.reload();
  }

  let current = '';
  function open(tab) {
    current = tab;
    for (const id of ['stock', 'finds', 'bills', 'pay', 'manage', 'staff']) $(id).hidden = id !== tab;
    document.querySelectorAll('#nav button').forEach(b => b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'));
    if (tab === 'stock' && !stockLoaded) stockStart();
    if (tab === 'manage') manageStart();
    if (tab === 'staff') loadStaff();
    if (tab === 'finds') loadFinds();
    else $('pick-bar').hidden = !(tab === 'stock' && picking);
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

  /* ---------- the stock as last read, kept on this phone so that it is there at once next time. No tokens. ---------- */
  const CACHE_DAYS = 3;
  const cacheKey = () => 'rd.stock.' + me.email;
  let stockAt = 0;

  function saveCache(names) {
    try { localStorage.setItem(cacheKey(), JSON.stringify({ at: stockAt, names, devices: devices.map(d => ({ ...d, busy: false, problem: '' })) })); }
    catch (e) { localStorage.removeItem(cacheKey()); /* no room: the next visit reads the Sheets again */ }
  }

  function restoreStock() {
    if (devices.length) return;
    try {
      const c = JSON.parse(localStorage.getItem(cacheKey()) || 'null');
      if (!c || Date.now() - c.at > CACHE_DAYS * 864e5) return;
      const ids = new Set(books().map(b => b.id)); // only Sheets this account is still given
      devices = c.devices.filter(d => ids.has(d.sheet));
      stockAt = c.at;
      fillFilters(c.names);
    } catch (e) { localStorage.removeItem(cacheKey()); }
  }

  const when = ms => new Intl.DateTimeFormat('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(ms));

  function fillFilters(names) {
    fill($('f-book'), 'ทุกชีต', names);
    fill($('f-tab'), 'ทุกแท็บ', Array.from(new Set(devices.map(d => d.tab))));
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
    if (sheetsLive()) { loadStock(); return; }
    restoreStock();
    if (devices.length) {
      box.append(el('button', { class: 'stale', type: 'button', on: { click: askSheets } }, `ข้อมูลเมื่อ ${when(stockAt)} · แตะเพื่อโหลดล่าสุด`));
      drawStock();
      return;
    }
    box.append(el('button', { class: 'btn', type: 'button', on: { click: askSheets } }, 'โหลดสต็อกจาก Google Sheets'),
      note(can('renting') ? 'ครั้งแรก Google จะถามสิทธิ์อ่านและแก้ไขชีต' : 'ครั้งแรก Google จะถามสิทธิ์อ่านชีต (อ่านอย่างเดียว)'));
  }

  let afterSheets = null; // what to do once Google has answered
  function askSheets(then) {
    afterSheets = typeof then === 'function' ? then : loadStock;
    if (CFG.shopAccount) { sheetsToken = { access: '', expires: Infinity }; afterSheets(); return; }
    const fail = text => {
      if (current === 'manage') { manageStart(); $('manage-state').append(note(text, 'card warn')); }
      else if (current === 'finds') { drawFinds(); $('finds-view').prepend(note(text, 'card warn')); }
      else { stockStart(); $('stock-state').append(note(text, 'card warn')); }
    };
    if (!tokenClient) {
      // Edit permission only for people who may tick devices in CheckDesk; everyone else stays read only.
      const scope = 'https://www.googleapis.com/auth/spreadsheets' + (can('renting') ? '' : '.readonly');
      tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: CFG.googleClientId,
        scope,
        login_hint: me.email,
        prompt: '', // ask only the first time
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

  // With the shop account the site's own server opens the Sheets, after checking this person's rights; no Google window.
  async function sheetsCall(path, options = {}) {
    const type = options.body ? { 'Content-Type': 'application/json' } : {};
    if (!CFG.shopAccount) return getJson('https://sheets.googleapis.com/v4/spreadsheets/' + path,
      { ...options, headers: { Authorization: 'Bearer ' + sheetsToken.access, ...type } });
    if (Date.now() > session.expires - 60000) await renew();
    try { return await getJson('/api/sheets/' + path, { ...options, headers: { Authorization: 'Bearer ' + session.access, ...type } }); }
    catch (e) {
      if (e.status === 401) throw new Problem('หมดเวลาเข้าสู่ระบบ ออกจากระบบแล้วเข้าใหม่', 403);
      if (e.status === 403 || e.status === 404) throw new Problem('เปิดชีตนี้ไม่ได้ (บัญชีคุณไม่มีสิทธิ์ หรือชีตยังไม่ได้แชร์ให้บัญชีกลาง)', e.status);
      throw e;
    }
  }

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
      out.push({ sn, f, book, tab, mark, sheet: sheetId, check: checkable && { id: sheetId, snCol, foundCol, headRow: h + 1, row: h + n + 2 },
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
    stockAt = Date.now();
    if (!problems.length) saveCache(names);
    box.replaceChildren(...problems.map(p => note(p, 'card warn')));
    if (problems.length) box.append(el('button', { class: 'btn', type: 'button', on: { click: askSheets } }, 'ลองอีกครั้ง'));
    fillFilters(names);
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
    if (!sheetsLive()) { // one tap: Google first (the window must open from the tap), then read again and save
      askSheets(async () => {
        await loadStock();
        const fresh = devices.find(x => x.sheet === d.sheet && x.tab === d.tab && x.sn === d.sn);
        if (fresh && fresh.check) await setFound(fresh, found);
        if (current === 'finds') drawFinds();
      });
      return;
    }
    if (!found && !window.confirm(`เปลี่ยน ${d.sn} เป็น "ไม่เจอ" ? เครื่องหมาย ${d.mark} จะถูกลบ`)) return;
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
        saveCache(Array.from($('f-book').options, o => o.value).filter(Boolean));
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
    if (CFG.shopAccount) return; // the site's server records each write itself
    api('/rest/v1/activity', { method: 'POST', body: JSON.stringify({ email: me.email, app_id: 'renting', action: 'sheet:write',
      detail: detail.slice(0, 500), devices: count }) })
      .catch(() => { /* the Sheet is already saved; a missing history line must not undo that */ });
  }
  const record = (d, found) => history(`${d.book} · ${d.tab} (มือถือ: ${found ? 'เจอ' : 'ไม่เจอ'})`, 1);

  function fill(select, all, list) {
    const keep = select.value;
    select.replaceChildren(el('option', { value: '' }, all), ...list.map(n => el('option', { value: n }, n)));
    if (list.includes(keep)) select.value = keep;
  }

  const svg = path => {
    const ns = 'http://www.w3.org/2000/svg', box = document.createElementNS(ns, 'svg'), line = document.createElementNS(ns, 'path');
    box.setAttribute('viewBox', '0 0 24 24'); box.setAttribute('aria-hidden', 'true'); line.setAttribute('d', path); box.append(line);
    return box;
  };
  const PENCIL = 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4';
  const CAMERA = 'M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM12 10a3.5 3.5 0 1 0 0 7a3.5 3.5 0 0 0 0-7z';
  const IMAGE = 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4';
  const priceText = v => /^\d+(\.\d+)?$/.test(String(v).trim()) ? Number(v).toLocaleString('en-US') : String(v);
  const tag = (text, cls) => (text ? el('span', { class: 'tag ' + (cls || '') }, text) : null);
  const devKey = d => [d.sheet, d.tab, d.sn].join('|');
  let picking = null; // the devices chosen while a find list is being made

  function cardButtons(d) {
    const tick = d.check && can('renting');
    if (!tick && !can('renting') && !CFG.photos) return null;
    const mark = (found, label) => el('button', { type: 'button', class: found ? 'yes' : 'no', 'aria-pressed': String(found === Boolean(d.mark)),
      disabled: d.busy ? '' : null, on: { click: () => setFound(d, found) } }, label);
    const tool = (name, path, run, label) => el('button', { type: 'button', class: 'icon', 'aria-label': name, on: { click: run } }, svg(path), label && el('span', null, label));
    return el('div', { class: 'found' }, tick && mark(true, '✓ เจอ'), tick && mark(false, '✕ ไม่เจอ'),
      can('renting') && tool('แก้ไข', PENCIL, () => manage(d.sn)), CFG.photos && tool('รูป', CAMERA, () => photos(d), d.mark && can('renting') && 'ถ่ายรูป'));
  }

  function stockCard(d) {
    const f = d.f, lock = f['Unlock Status'] || '';
    const rest = Object.entries(f).filter(([k]) => !['Article Description', 'Battery', 'Price', 'Unlock Status', 'Keep Place', PHOTO_HEAD].includes(k));
    return el('div', { class: 'card' },
      picking && el('label', { class: 'pickrow' }, el('input', { type: 'checkbox', checked: picking.has(devKey(d)) ? '' : null,
        on: { change: e => { picking[e.target.checked ? 'add' : 'delete'](devKey(d)); drawPickBar(); } } }), 'เลือกเข้ารายการ'),
      el('div', { class: 'row' }, el('span', { class: 'name' }, f['Article Description'] || d.sn), f.Price && el('span', { class: 'price' }, priceText(f.Price))),
      el('div', { class: 'row' }, el('span', { class: 'sn' }, d.sn), el('span', { class: 'chip' }, d.tab)),
      el('div', { class: 'tags' }, tag(d.book), f.Battery && tag('แบต ' + f.Battery),
        tag(lock, /unlock/i.test(lock) ? 'green' : /lock/i.test(lock) ? 'red' : ''), tag(f['Keep Place'])),
      ...rest.map(([k, v]) => el('div', { class: 'meta' }, k + ': ' + v)),
      d.mark && el('div', { class: 'meta ok' }, 'เจอแล้ว ' + d.mark.replace(/^✓\s*/, '')),
      d.busy && el('div', { class: 'meta' }, 'กำลังบันทึก…'),
      d.problem && el('div', { class: 'msg' }, d.problem),
      cardButtons(d));
  }

  function shownDevices() {
    const ws = words($('q').value), book = $('f-book').value, tab = $('f-tab').value, state = $('f-found').value;
    return devices.filter(d => (!book || d.book === book) && (!tab || d.tab === tab) && hit(d.text, ws)
      && (!state || (d.check && (state === 'yes') === Boolean(d.mark))));
  }

  function drawStock() {
    const ws = words($('q').value), list = shownDevices();
    const count = devices.length ? el('div', { class: 'row meta' },
      el('span', null, `พบ ${list.length.toLocaleString()} เครื่อง` + (list.length > LIMIT ? ` (แสดง ${LIMIT} แรก พิมพ์ค้นหาให้แคบลง)` : '')),
      can('renting') && !picking ? el('button', { type: 'button', class: 'link', on: { click: () => { picking = new Set(); drawStock(); } } }, 'ทำรายการหาเครื่อง') : null) : null;
    // A serial number that is nowhere in the stock can be added from here.
    const typed = RD_SCAN.norm($('q').value);
    const add = can('renting') && devices.length && !list.length && ws.length === 1 && RD_SCAN.candidates($('q').value).length
      && !devices.some(d => RD_SCAN.norm(d.sn) === typed)
      && el('button', { class: 'btn', type: 'button', on: { click: () => manage(typed, true) } }, `เพิ่มเครื่องใหม่ SN ${typed}`);
    $('stock-list').replaceChildren(...[count, add, ...list.slice(0, LIMIT).map(stockCard)].filter(Boolean));
    drawPickBar();
  }

  function drawPickBar() {
    const bar = $('pick-bar');
    bar.hidden = !picking || current !== 'stock';
    if (!picking) return;
    bar.replaceChildren(el('span', null, `เลือกแล้ว ${picking.size} เครื่อง`),
      el('button', { type: 'button', on: { click: () => { for (const d of shownDevices().slice(0, 500)) picking.add(devKey(d)); drawStock(); } } }, 'เลือกที่แสดง'),
      el('button', { type: 'button', on: { click: () => { picking = null; drawStock(); } } }, 'ยกเลิก'),
      el('button', { type: 'button', class: 'grad', disabled: picking.size ? null : '', on: { click: nameList } }, 'บันทึกรายการ'));
  }

  /* ---------- lists of devices to go and find, kept in the back office so every phone sees them ---------- */
  let finds = null, openList = null, hideDone = false, listQuery = '';
  const localDay = v => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date(v));
  const listProblem = e => ({ 401: 'บัญชีนี้ไม่มีสิทธิ์', 403: 'บัญชีนี้ไม่มีสิทธิ์', 429: 'บันทึกถี่เกินไป รอ 1 นาที',
    507: 'มีรายการเก่าเต็มแล้ว ลบรายการที่ไม่ใช้ก่อน' }[e.status] || e.message || 'ทำรายการไม่สำเร็จ');
  // the same facts CheckDesk puts in its list file: nothing about remarks, notes or customers
  const findItem = d => ({ side: d.book.slice(0, 200), desc: String(d.f['Article Description'] || '').slice(0, 200), sn: d.sn.slice(0, 200),
    battery: String(d.f.Battery || '').slice(0, 20), price: Number(String(d.f.Price || '').replace(/[^\d.]/g, '')) || 0, keep: String(d.f['Keep Place'] || '').slice(0, 100) });

  function nameList() {
    const chosen = devices.filter(d => picking.has(devKey(d))).slice(0, 500);
    const name = el('input', { type: 'text', maxlength: '60', value: 'เช็คหาเครื่อง ' + thDate(today()), 'aria-label': 'ชื่อรายการ' });
    const status = el('div', { class: 'msg' });
    const save = el('button', { type: 'button', class: 'btn', on: { click: async () => {
      save.disabled = true;
      try {
        await api('/rest/v1/find_lists', { method: 'POST', headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ name: name.value.trim() || 'เช็คหาเครื่อง', items: chosen.map(findItem) }) });
        $('panel').close(); picking = null; openList = null; drawStock(); open('finds');
      } catch (e) { status.textContent = listProblem(e); save.disabled = false; }
    } } }, `บันทึก ${chosen.length} เครื่อง`);
    panel('ชื่อรายการหาเครื่อง', name, status, save);
  }

  // which devices are ticked is remembered on this phone, list by list
  const ticks = () => { try { return JSON.parse(localStorage.getItem('rd.ticks') || '{}'); } catch (e) { return {}; } };
  const saveTicks = all => { try { localStorage.setItem('rd.ticks', JSON.stringify(all)); } catch (e) { /* ticks last until the page closes */ } };
  const tickSet = id => new Set(ticks()[id] || []);

  async function loadFinds() {
    if (!finds) $('finds-view').replaceChildren(note('กำลังโหลด…'));
    else drawFinds();
    restoreStock();
    try {
      finds = await api('/rest/v1/find_lists?select=id,name,items,created_by,created_at&order=created_at.desc&limit=200');
      const all = ticks(), ids = new Set(finds.map(l => l.id));
      for (const k of Object.keys(all)) if (!ids.has(k)) delete all[k];
      saveTicks(all);
      drawFinds();
    } catch (e) { $('finds-view').replaceChildren(note(listProblem(e), 'card warn')); }
  }

  const stockFor = item => {
    const sn = RD_SCAN.norm(item.sn), same = devices.filter(d => RD_SCAN.norm(d.sn) === sn);
    return same.find(d => d.check) || same[0];
  };
  const tickKey = (list, item) => item.sn || '#' + list.items.indexOf(item);
  const itemName = i => (i.model ? [i.model, i.storage].filter(Boolean).join(' ') : i.desc || i.sn);

  function drawFinds() {
    if (!finds) return;
    const list = finds.find(l => l.id === openList);
    if (list) { drawList(list); return; }
    openList = null;
    const cards = finds.map(l => {
      const got = tickSet(l.id), done = l.items.filter(i => got.has(tickKey(l, i))).length;
      return el('button', { type: 'button', class: 'card list', on: { click: () => { openList = l.id; listQuery = ''; drawFinds(); window.scrollTo(0, 0); } } },
        el('div', { class: 'row' }, el('span', { class: 'name' }, l.name), el('span', { class: 'chip' }, `${done}/${l.items.length} เครื่อง`)),
        el('div', { class: 'meta' }, `${thDate(localDay(l.created_at))} · ${String(l.created_by).split('@')[0]}`));
    });
    $('finds-view').replaceChildren(el('h1', null, 'รายการหาเครื่อง'), ...cards, ...(cards.length ? [] : [note(can('renting')
      ? 'ยังไม่มีรายการ ไปที่ “ค้นหาเครื่อง” แล้วกด “ทำรายการหาเครื่อง”' : 'ยังไม่มีรายการ')]));
  }

  function tickItem(list, item, on) {
    const all = ticks(), set = new Set(all[list.id] || []);
    set[on ? 'add' : 'delete'](tickKey(list, item));
    all[list.id] = [...set];
    saveTicks(all);
    const d = item.sn ? stockFor(item) : null;
    drawFinds();
    // the same Found mark as the search page, so that everyone sees it
    if (d && d.check && can('renting') && on !== Boolean(d.mark)) setFound(d, on).then(drawFinds);
  }

  function huntRow(list, item, got) {
    const d = item.sn ? stockFor(item) : null, done = got.has(tickKey(list, item)), sub = item.model ? [item.color, item.region].filter(Boolean).join(' · ') : '';
    return el('div', { class: 'card hunt' + (done ? ' done' : '') },
      el('input', { type: 'checkbox', 'aria-label': 'เจอ ' + item.sn, checked: done ? '' : null, on: { change: e => tickItem(list, item, e.target.checked) } }),
      el('div', { class: 'what' },
        el('div', { class: 'row' }, el('span', { class: 'name' }, itemName(item)), item.price ? el('span', { class: 'money' }, priceText(item.price)) : null),
        sub && el('div', { class: 'meta' }, sub),
        el('div', { class: 'sn' }, ...(item.sn ? [item.sn.slice(0, -4), el('b', null, item.sn.slice(-4))] : ['ไม่มี SN'])),
        el('div', { class: 'tags' }, item.battery && tag('แบต ' + item.battery), item.box && tag('มีกล่อง')),
        d && d.mark && el('div', { class: 'meta ok' }, 'ในชีต: เจอแล้ว ' + d.mark.replace(/^✓\s*/, '')),
        d && d.busy && el('div', { class: 'meta' }, 'กำลังบันทึก…'),
        d && d.problem && el('div', { class: 'msg' }, d.problem),
        d && CFG.photos && can('renting') && el('button', { type: 'button', class: 'link', on: { click: () => photos(d) } }, 'รูปเครื่องนี้')));
  }

  function drawList(list) {
    const got = tickSet(list.id), done = list.items.filter(i => got.has(tickKey(list, i))).length;
    const rows = el('div');
    const paint = () => {
      const q = listQuery.toLowerCase().replace(/\s+/g, ''), groups = new Map();
      for (const item of list.items) {
        if (q ? ![item.sn, item.desc, item.model, item.keep].join('').toLowerCase().replace(/\s+/g, '').includes(q) : hideDone && got.has(tickKey(list, item))) continue;
        const key = [item.side, item.keep ? 'ที่เก็บ ' + item.keep : 'ไม่ระบุที่เก็บ'].filter(Boolean).join(' · ');
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(item);
      }
      const out = [];
      for (const key of [...groups.keys()].sort((a, b) => a.localeCompare(b, 'th', { numeric: true }))) {
        out.push(el('div', { class: 'group' }, `${key} (${groups.get(key).length})`), ...groups.get(key).map(i => huntRow(list, i, got)));
      }
      rows.replaceChildren(...(out.length ? out : [note(done === list.items.length ? 'เจอครบแล้ว' : 'ไม่พบเครื่องตามที่พิมพ์')]));
    };
    const progress = el('i');
    progress.style.width = (done * 100 / list.items.length) + '%';
    const search = el('input', { type: 'search', placeholder: 'พิมพ์ SN 4 ตัวท้าย หรือรุ่น', value: listQuery, autocomplete: 'off', on: { input: e => { listQuery = e.target.value; paint(); } } });
    const mine = me.admin || (can('renting') && list.created_by === me.email.toLowerCase());
    $('finds-view').replaceChildren(
      el('button', { type: 'button', class: 'link', on: { click: () => { openList = null; drawFinds(); } } }, '‹ รายการทั้งหมด'),
      el('h1', null, list.name),
      el('div', { class: 'meta' }, `เจอแล้ว ${done} / ${list.items.length} เครื่อง`), el('div', { class: 'bar' }, progress),
      can('renting') && !devices.length ? el('button', { type: 'button', class: 'stale', on: { click: () => askSheets(() => loadStock().then(drawFinds)) } }, 'โหลดสต็อกก่อน เพื่อให้ติ๊กแล้วบันทึกลงชีต') : '',
      search,
      el('label', { class: 'chk' }, el('input', { type: 'checkbox', checked: hideDone ? '' : null, on: { change: e => { hideDone = e.target.checked; paint(); } } }), 'ซ่อนที่เจอแล้ว'),
      rows,
      el('button', { type: 'button', class: 'btn', on: { click: () => shareLeft(list, got) } }, 'ส่งรายการที่ยังไม่เจอ'),
      mine ? el('button', { type: 'button', class: 'btn plain', on: { click: async () => {
        if (!window.confirm(`ลบรายการ “${list.name}” ?`)) return;
        try { await api(`/rest/v1/find_lists?id=eq.${encodeURIComponent(list.id)}`, { method: 'DELETE' }); openList = null; await loadFinds(); }
        catch (e) { window.alert(listProblem(e)); }
      } } }, 'ลบรายการนี้') : '');
    paint();
  }

  async function shareLeft(list, got) {
    const left = list.items.filter(i => !got.has(tickKey(list, i)));
    const text = [list.name, left.length ? `ยังไม่เจอ ${left.length} เครื่อง` : `เจอครบ ${list.items.length} เครื่อง`,
      ...left.map(i => '- ' + [itemName(i), i.color, i.sn && 'SN ' + i.sn, i.keep && 'ที่เก็บ ' + i.keep].filter(Boolean).join(' · '))].join('\n');
    try {
      if (navigator.share) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); window.alert('คัดลอกแล้ว วางใน LINE ได้เลย'); }
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      const out = el('textarea', { rows: '10', readonly: '' });
      out.value = text;
      panel('คัดลอกข้อความนี้', out);
    }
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
    const choose = (label, camera) => el('label', null, svg(camera ? CAMERA : IMAGE), label, el('input', { type: 'file', accept: 'image/*', class: 'file',
      capture: camera ? 'environment' : null, on: { change: e => { const file = e.target.files[0]; e.target.value = ''; if (file) onFile(file); } } }));
    return el('div', { class: 'picks' }, choose('ถ่ายรูป', true), choose('เลือกรูปในเครื่อง', false));
  }

  // The live camera: frames are read one after another until the box is closed. Nothing is chosen without a tap.
  function liveScan(video, status, show) {
    let stream = null, stopped = false;
    const stop = () => { stopped = true; if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; };
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
        if (stopped) return stop();
        video.srcObject = stream;
        await video.play();
      } catch (e) {
        video.parentElement.hidden = true;
        status.textContent = 'เปิดกล้องไม่ได้ อนุญาตการใช้กล้องให้เว็บนี้ หรือใช้รูปถ่ายด้านล่าง';
        return stop();
      }
      status.textContent = 'กำลังเตรียมตัวอ่าน… ครั้งแรกต้องโหลดประมาณ 7 MB';
      const seen = new Map();
      while (!stopped) {
        try {
          const list = await RD_SCAN.readFrame(video);
          if (stopped) return;
          status.textContent = 'ให้บรรทัด Serial อยู่ในกรอบ แล้วถือนิ่ง ๆ';
          let changed = false;
          for (const sn of list) {
            seen.set(sn, (seen.get(sn) || 0) + 1);
            // shown once it matches stock, or once two frames agree
            if (seen.get(sn) === 2 || (seen.get(sn) === 1 && RD_SCAN.match(sn, devices.map(d => d.sn)))) changed = true;
          }
          if (changed) show([...seen].filter(([sn, n]) => n > 1 || RD_SCAN.match(sn, devices.map(d => d.sn)))
            .sort((x, y) => y[1] - x[1]).map(x => x[0]).slice(0, 4));
        } catch (e) {
          status.textContent = e.message || 'อ่านจากกล้องไม่ได้';
          return stop();
        }
        await new Promise(ok => setTimeout(ok, 250));
      }
    })();
    return stop;
  }

  function scan() {
    const status = el('div', { class: 'note', role: 'status' }, 'กำลังเปิดกล้อง…');
    const results = el('div');
    const video = el('video', { playsinline: '', autoplay: '' });
    video.muted = true;
    const view = el('div', { class: 'live' }, video, el('i'));
    const useSerial = sn => { $('panel').close(); $('q').value = sn; drawStock(); };
    const choice = read => {
      const hit = RD_SCAN.match(read, devices.map(d => d.sn));
      const known = hit && devices.find(d => d.sn === hit.sn);
      const sn = hit ? hit.sn : read;
      const what = !devices.length ? 'ยังไม่ได้โหลดสต็อก' : !known ? 'ไม่พบในสต็อก'
        : (hit.exact ? 'อยู่ในสต็อก: ' : `ใกล้เคียงในสต็อก (อ่านได้ ${read}): `) + (known.f['Article Description'] || known.tab);
      return el('button', { type: 'button', class: 'pick', on: { click: () => useSerial(sn) } }, el('span', { class: 'sn' }, sn), el('span', { class: 'meta' }, what));
    };
    const box = el('input', { type: 'search', placeholder: 'แก้หรือพิมพ์ Serial เอง', autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false' });
    const typed = el('div', null, box, el('button', { type: 'button', class: 'btn', on: { click: () => { const sn = RD_SCAN.norm(box.value); if (sn) useSerial(sn); } } }, 'ค้นหาเลขนี้'));
    // readings that match stock come first
    const inStock = sn => (RD_SCAN.match(sn, devices.map(d => d.sn)) ? 1 : 0);
    const show = list => results.replaceChildren(...[...list].sort((a, b) => inStock(b) - inStock(a)).map(choice));
    let busy = false, stop = () => {};
    panel('สแกน Serial', view, status, results, typed, pickPhoto(async file => {
      if (busy) return;
      busy = true;
      stop();
      view.hidden = true;
      results.replaceChildren();
      status.textContent = 'กำลังอ่านรูป…';
      try {
        const list = await RD_SCAN.read(file, p => { status.textContent = `กำลังอ่านตัวอักษร ${Math.round(p * 100)}%`; });
        status.textContent = list.length ? 'เทียบกับเครื่องจริง แล้วแตะเลขที่ถูก' : 'อ่านเลข Serial ไม่ได้ ลองถ่ายใกล้ขึ้น หรือพิมพ์เอง';
        show(list);
        box.value = list[0] || '';
      } catch (e) {
        status.textContent = e.message || 'อ่านรูปไม่ได้';
      }
      busy = false;
    }));
    stop = liveScan(video, status, show);
    $('panel').addEventListener('close', () => stop(), { once: true });
  }

  /* ---------- device photos, kept in the back office; the server decides who may see and add them ---------- */
  const photoProblem = e => ({ 401: 'บัญชีนี้ไม่มีสิทธิ์', 403: 'บัญชีนี้ไม่มีสิทธิ์', 409: 'เครื่องนี้มีรูปครบ 8 รูปแล้ว',
    429: 'อัปรูปถี่เกินไป รอ 1 นาที', 507: 'พื้นที่เก็บรูปเต็ม ลบรูปเก่าก่อน' }[e.status] || e.message || 'ทำรายการไม่สำเร็จ');

  const PHOTO_HEAD = 'รูป';
  // The device's row gets a link that opens its photos on this site, after sign-in. The column goes after the last one.
  async function linkPhotos(d, sn) {
    const id = encodeURIComponent(d.sheet), tab = quoted(d.tab), base = id + '/values/';
    const values = (await sheetsCall(base + encodeURIComponent(tab))).values || [];
    const text = (r, i) => String((values[r] || [])[i] === undefined ? '' : values[r][i]).trim();
    const h = values.slice(0, 10).findIndex(r => r.some(c => String(c).trim().toUpperCase() === 'SN'));
    const snCol = h < 0 ? -1 : values[h].findIndex(c => String(c).trim().toUpperCase() === 'SN');
    const rows = values.map((r, i) => i).filter(i => h >= 0 && i > h && text(i, snCol).toLowerCase() === d.sn.toLowerCase());
    if (rows.length !== 1) throw new Problem('หาแถวของเครื่องนี้ในชีตไม่เจอแน่ชัด');
    const put = (col, row, value) => sheetsCall(`${base}${encodeURIComponent(`${tab}!${colName(col)}${row + 1}`)}?valueInputOption=RAW`,
      { method: 'PUT', body: JSON.stringify({ values: [[value]] }) });
    let col = values[h].findIndex(c => String(c).trim() === PHOTO_HEAD);
    if (col < 0) {
      col = Math.max(...values.map(r => r.length));
      const meta = await sheetsCall(`${id}?fields=sheets.properties(title,sheetId,gridProperties.columnCount)`);
      const props = meta.sheets.map(x => x.properties).find(x => x.title === d.tab);
      if (col >= props.gridProperties.columnCount) await sheetsCall(id + ':batchUpdate', { method: 'POST',
        body: JSON.stringify({ requests: [{ appendDimension: { sheetId: props.sheetId, dimension: 'COLUMNS', length: col + 1 - props.gridProperties.columnCount } }] }) });
      await put(col, h, PHOTO_HEAD);
    }
    const link = (CFG.siteUrl || location.origin + location.pathname) + '?photos=' + sn;
    if (text(rows[0], col) !== link) await put(col, rows[0], link);
  }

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
      el('figcaption', { class: 'meta' }, thDate(localDay(r.created_at))),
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
      } catch (e) { status.textContent = photoProblem(e); return; }
      if (!d.sheet) return; // opened from the link: it is in the Sheet already
      const saved = status.textContent;
      status.textContent = 'กำลังใส่ลิงก์รูปในชีต…';
      try {
        if (!sheetsLive()) throw new Problem('ยังไม่ได้เชื่อมชีต');
        await linkPhotos(d, sn);
        status.textContent = saved + ' · ใส่ลิงก์ในชีตแล้ว';
      } catch (e) { status.textContent = `${saved} · รูปบันทึกแล้ว แต่ใส่ลิงก์ในชีตไม่สำเร็จ: ${e.message}`; }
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
    if (path === '/api/find-list') { // CheckDesk's "ส่งขึ้นมือถือ": the database checks the fields and who may
      const { name, items } = JSON.parse(bodyText) || {};
      try { await api('/rest/v1/find_lists', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ name, items }) }); }
      catch (e) { refuse('upstream_error', listProblem(e)); }
      return reply({ ok: true });
    }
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
        const veil = doc.querySelector('#modal-root .veil');
        if (veil) veil.click(); // CheckDesk closes its form this way only if nothing was typed in it
        if (doc.getElementById('modal-root').firstChild) return; // something is being filled in: leave it alone
        if (!isNew) {
          fill(doc.getElementById('q'), sn);
          await new Promise(r => setTimeout(r, 300)); // CheckDesk waits a moment before it filters
          doc.getElementById('list').scrollIntoView();
          return;
        }
        doc.getElementById('add').click();
        const field = doc.getElementById('f-sn');
        if (field && sn) fill(field, sn);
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

  let billView = 'waiting';
  const segment = (id, value) => { for (const b of $(id).children) b.setAttribute('aria-pressed', String(b.dataset.v === value)); };

  function drawBills() {
    segment('b-seg', billView);
    if (!bills) return;
    const ws = words($('bq').value);
    const list = bills.filter(b => (billView === 'all' || (b.status === 'waiting') === (billView === 'waiting'))
      && hit(`${b.bill_no} ${b.shop} ${b.issuer} ${itemText(b.items)}`.toLowerCase(), ws));
    const cards = list.slice(0, LIMIT).map(b => el('div', { class: 'card' },
      el('div', { class: 'row' }, el('span', { class: 'name' }, b.shop || '—'), el('span', { class: 'money' }, b.pending ? 'รอราคา' : baht(b.total))),
      el('div', { class: 'meta' }, [b.bill_no && 'เลขบิล ' + b.bill_no, thDate(b.bill_date), b.issuer, b.lines && b.lines + ' เครื่อง'].filter(Boolean).join(' · ')),
      el('div', { class: 'tags' }, el('span', { class: 'chip ' + (b.status === 'waiting' ? 'amber' : 'green') }, b.status === 'waiting' ? 'รอคีย์หลังบ้าน' : 'คีย์แล้ว')),
      itemLines(b.items)));
    const empty = !bills.length ? 'ยังไม่มีบิลในระบบหลังบ้าน บิลจะขึ้นหลัง BillDesk บนคอมส่งขึ้นมา'
      : billView === 'waiting' && !ws.length ? 'ไม่มีบิลรอคีย์' : 'ไม่พบบิลที่ค้นหา';
    $('bills-list').replaceChildren(...(cards.length ? cards : [note(empty)]));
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

  let payView = null;
  const daysAfter = due => Math.round((Date.parse(today()) - Date.parse(due)) / 864e5);

  function drawPay() {
    if (!pay) return;
    const ws = words($('pq').value), now = today();
    const dueNow = b => b.left > 0 && Boolean(b.due_date) && b.due_date <= now;
    if (!payView) payView = pay.some(dueNow) ? 'today' : 'open';
    segment('p-seg', payView);
    const total = test => pay.filter(test).reduce((a, b) => a + b.left, 0);
    $('pay-sum').replaceChildren(el('div', { class: 'sum' },
      el('div', { class: 'today' }, 'ครบกำหนดวันนี้', el('b', null, baht(total(b => b.due_date === now)))),
      el('div', { class: 'owed' }, 'ค้างชำระ', el('b', null, baht(total(() => true))),
        el('span', null, 'เกินกำหนด ' + baht(total(b => b.status === 'overdue'))))));
    const views = { today: dueNow, open: b => b.left > 0 || b.status === 'pending', paid: b => b.status === 'paid', all: () => true };
    const list = pay.filter(b => views[payView](b) && hit(`${b.bill_no} ${b.shop} ${b.issuer} ${itemText(b.items)}`.toLowerCase(), ws));
    const chip = b => {
      if (b.status === 'overdue') return ['เกินกำหนด ' + daysAfter(b.due_date) + ' วัน', 'red'];
      if (b.left > 0 && b.due_date === now) return ['ครบกำหนดวันนี้', 'amber'];
      return STATUS[b.status];
    };
    const cards = list.slice(0, LIMIT).map(b => el('div', { class: 'card' },
      el('div', { class: 'row' }, el('span', { class: 'name' }, b.shop || '—'), el('span', { class: 'money' }, b.pending ? 'รอราคา' : baht(b.left || b.total))),
      el('div', { class: 'meta' }, [b.bill_no && 'จากบิล ' + b.bill_no, thDate(b.bill_date), b.issuer].filter(Boolean).join(' · ')),
      !b.pending && el('div', { class: 'meta' }, `ยอดบิล ${baht(b.total)} · รับแล้ว ${baht(b.paid)}` + (b.due_date && b.left ? ` · ครบกำหนด ${thDate(b.due_date)}` : '')),
      b.note && el('div', { class: 'meta' }, 'หมายเหตุ: ' + b.note),
      el('div', { class: 'tags' }, el('span', { class: 'chip ' + chip(b)[1] }, chip(b)[0])),
      itemLines(b.items)));
    const empty = { today: 'ไม่มีบิลครบกำหนดหรือเกินกำหนด', open: 'ไม่มีบิลค้าง', paid: 'ยังไม่มีบิลที่จ่ายครบ', all: 'ยังไม่มีบิล' }[payView];
    $('pay-list').replaceChildren(...(cards.length ? cards : [note(ws.length ? 'ไม่พบบิลที่ค้นหา' : empty)]));
  }

  /* ---------- wiring ---------- */
  $('q').addEventListener('input', drawStock);
  $('f-book').addEventListener('change', drawStock);
  $('f-tab').addEventListener('change', drawStock);
  $('f-found').addEventListener('change', drawStock);
  $('bq').addEventListener('input', drawBills);
  $('pq').addEventListener('input', drawPay);
  for (const b of $('b-seg').children) b.addEventListener('click', () => { billView = b.dataset.v; drawBills(); });
  for (const b of $('p-seg').children) b.addEventListener('click', () => { payView = b.dataset.v; drawPay(); });
  $('logout').addEventListener('click', logout);
  $('scan').addEventListener('click', scan);
  addEventListener('resize', () => { if (current === 'manage') fitManage(); });
  $('reload').addEventListener('click', () => {
    if (current === 'manage') { const doc = $('cd').contentDocument; if (sheetsLive() && doc && doc.getElementById('reload')) doc.getElementById('reload').click(); else manageStart(); }
    if (current === 'stock') { stockLoaded = false; if (sheetsToken && Date.now() < sheetsToken.expires) loadStock(); else askSheets(); }
    if (current === 'bills') loadBills();
    if (current === 'finds') loadFinds();
    if (current === 'pay') loadPay();
    if (current === 'staff') loadStaff();
  });
  $('account').addEventListener('click', accountPanel);
  $('login-tabs').hidden = !CFG.staff;
  document.querySelectorAll('#login-tabs button').forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));
  $('pw-login').hidden = !CFG.shopAccount;
  $('pw-show').addEventListener('click', () => {
    const show = $('pw').type === 'password';
    $('pw').type = show ? 'text' : 'password';
    $('pw-show').setAttribute('aria-pressed', String(show));
  });
  $('pw-login').addEventListener('submit', async ev => {
    ev.preventDefault();
    const msg = $('signin-msg'), id = $('pw-id').value.trim();
    if (!/^(rd)?\d{1,6}$/i.test(id) || !$('pw').value) { msg.textContent = 'ใส่รหัสพนักงาน เช่น RD0001 และรหัสผ่าน'; return; }
    msg.textContent = '';
    $('pw-go').disabled = true;
    try {
      const out = await server('POST', { staff_id: id, password: $('pw').value });
      session = { access: out.access_token, expires: Date.now() + (out.expires_in || 3600) * 1000 };
      $('pw').value = '';
      await signedIn();
    } catch (e) {
      msg.textContent = e.status === 401 ? 'รหัสพนักงานหรือรหัสผ่านไม่ถูกต้อง (ผิด 5 ครั้งต้องรอ 15 นาที)' : e.status === 429 ? 'ลองหลายครั้งเกินไป รอสักครู่' : e.message;
    }
    $('pw-go').disabled = false;
  });
  document.querySelectorAll('#nav button').forEach(b => b.addEventListener('click', () => {
    if (b.dataset.tab === 'manage' && current !== 'manage') manage('', true); else open(b.dataset.tab);
  }));
  // a person who signed in before is let straight in where the host keeps the sign-in cookie
  async function start() {
    if (CFG.sessionPath) {
      $('signin-msg').textContent = 'กำลังเข้าสู่ระบบ…';
      try { await auth('refresh_token', {}); await signedIn(); if (me) return; } catch (e) { session = null; $('signin-msg').textContent = ''; }
    }
    setupGoogle();
  }
  start();
})();
