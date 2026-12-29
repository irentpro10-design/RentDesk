/* RentDesk shared alerts. The same file is used by every program (test_ui.py checks the copies match).
 * WorkHubUI.explain(error) -> {title, cause, fix, level, detail}
 * WorkHubUI.error(error, {app, action}) shows a card: what went wrong, why, how to fix it, and a copy button.
 */
(function (root) {
  'use strict';
  var LEVELS = { info: 'ข้อมูล', warning: 'ควรตรวจสอบ', error: 'ผิดพลาด', critical: 'ร้ายแรง' };
  /* First match wins. Test the code/text the program really returned; never guess a cause. */
  var RULES = [
    [/needs_reauth|401|unauthenticated|invalid_grant|token.*expired|เข้าสู่ระบบ Google ใหม่|ยังไม่ได้เข้าสู่ระบบ/i, 'ต้องเข้าสู่ระบบ Google ใหม่', 'การเข้าสู่ระบบ Google หมดอายุหรือยังไม่ได้เข้า', 'กดเข้าสู่ระบบ Google แล้วลองอีกครั้ง', 'warning'],
    [/has not been used|SERVICE_DISABLED|api.*disabled/i, 'ยังไม่ได้เปิด Google Sheets API', 'โปรเจกต์ Google Cloud ที่ใช้ยังไม่เปิด Google Sheets API', 'เปิด Google Cloud Console แล้ว Enable Google Sheets API รอประมาณ 5 นาทีแล้วลองใหม่'],
    [/forbidden|\b403\b|permission_denied|ไม่มีสิทธิ์/i, 'ไม่มีสิทธิ์เข้าถึงข้อมูลนี้', 'บัญชีที่ใช้อยู่ยังไม่ได้รับสิทธิ์', 'ให้เจ้าของชีตแชร์ให้บัญชีนี้ ถ้าต้องบันทึกข้อมูลให้เลือกสิทธิ์ Editor'],
    [/rate_limited|\b429\b|quota/i, 'เรียก Google ถี่เกินไป', 'Google จำกัดจำนวนครั้งต่อนาที', 'รอประมาณ 1 นาทีแล้วลองใหม่', 'warning'],
    [/upstream_error|\b50[0234]\b/i, 'บริการปลายทางขัดข้องชั่วคราว', 'เซิร์ฟเวอร์ตอบกลับว่าผิดพลาด', 'ถ้าเพิ่งสั่งบันทึก ให้เปิดชีตตรวจก่อน แล้วค่อยลองใหม่ เพื่อไม่ให้ข้อมูลซ้ำ'],
    [/Failed to fetch|NetworkError|ติดต่อเซิร์ฟเวอร์ไม่ได้|เชื่อมต่อ RentDesk ไม่ได้/i, 'ติดต่อโปรแกรมไม่ได้', 'โปรแกรมเบื้องหลังหยุดทำงาน หรืออินเทอร์เน็ตมีปัญหา', 'กลับไปที่ RentDesk ตรวจสถานะโปรแกรมนี้ แล้วกด เริ่มใหม่', 'critical'],
    [/ทุกคนที่มีลิงก์/, 'เปิดชีตนี้ไม่ได้', 'ชีตอาจไม่ได้แชร์แบบทุกคนที่มีลิงก์ หรืออินเทอร์เน็ตมีปัญหา', 'ตรวจอินเทอร์เน็ตและการแชร์ก่อน ถ้าเป็นชีตส่วนตัวให้ใช้ Apps Script URL ในตั้งค่าไฟล์'],
    [/not_found|\b404\b|ไม่พบไฟล์|FileNotFound|No such file/i, 'ไม่พบไฟล์หรือข้อมูลที่ต้องใช้', 'ไฟล์ถูกย้าย ลบ หรือลิงก์ไม่ถูกต้อง', 'ตรวจลิงก์หรือที่อยู่ไฟล์ แล้วเลือกใหม่'],
    [/tesseract/i, 'อ่านรูปไม่ได้', 'ไม่พบโปรแกรมอ่านตัวหนังสือ (Tesseract)', 'กลับไปที่ RentDesk เปิดรายละเอียด BillDesk แล้วกด ซ่อมโปรแกรม'],
    [/playwright|chromium/i, 'สร้าง PDF ไม่ได้', 'ไม่พบเบราว์เซอร์ที่ใช้สร้าง PDF', 'กลับไปที่ RentDesk เปิดรายละเอียด BillDesk แล้วกด ซ่อมโปรแกรม'],
    [/address already in use|10048|พอร์ต.*ถูก/i, 'พอร์ตถูกใช้งานอยู่', 'มีโปรแกรมอื่นใช้พอร์ตเดียวกัน', 'ปิดโปรแกรมที่ใช้พอร์ตนี้ แล้วกด Start ใหม่ใน RentDesk'],
    [/ชุดทดลอง/, 'ชุดทดลองไม่เขียนชีตจริง', 'ปิดการเขียนไว้เพื่อป้องกันข้อมูลจริง', 'ใช้ตรวจสอบและแก้รายการได้ตามปกติ การเขียนจะเปิดเมื่อติดตั้งชุดใช้งานจริง', 'info'],
    [/ซ้ำ/, 'ข้อมูลซ้ำ', '', 'ตรวจ Serial ในข้อความด้านล่าง แล้วแก้รายการที่ซ้ำ', 'warning']
  ];

  function text(err) {
    if (err == null) return '';
    if (typeof err === 'string') return err;
    return [err.code, err.message].filter(Boolean).join(': ') || String(err);
  }

  function explain(err) {
    var t = text(err);
    /* A program that knows the cause can say so itself. */
    if (err && err.title && err.fix) return { title: err.title, cause: err.cause || t, fix: err.fix, level: err.level || 'error', detail: t };
    var plain = t.replace(/\d{1,3}(,\d{3})+/g, '#'); /* 12,500 baht is not HTTP 500 */
    for (var i = 0; i < RULES.length; i++) {
      var r = RULES[i];
      if (r[0].test(plain)) return { title: r[1], cause: r[2] || t, fix: r[3], level: r[4] || 'error', detail: t };
    }
    return { title: 'ทำรายการไม่สำเร็จ', cause: t || 'โปรแกรมไม่ได้แจ้งสาเหตุ', fix: 'ลองอีกครั้ง ถ้ายังไม่ได้ ให้กดคัดลอกรายละเอียดแล้วส่งให้ผู้พัฒนา', level: 'error', detail: t };
  }

  function report(err, opts) {
    var x = explain(err), o = opts || {};
    return ['โปรแกรม: ' + (o.app || '-'), 'เวลา: ' + new Date().toLocaleString('th-TH'), 'ระดับ: ' + LEVELS[x.level],
      'กำลังทำ: ' + (o.action || '-'), 'ปัญหา: ' + x.title, 'สาเหตุ: ' + x.cause, 'รายละเอียด: ' + x.detail,
      err && err.stack ? String(err.stack) : ''].filter(Boolean).join('\n');
  }

  function copy(value) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(value);
    return new Promise(function (ok, no) {
      var ta = document.createElement('textarea');
      ta.value = value; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      var done = document.execCommand('copy'); ta.remove(); done ? ok() : no(new Error('copy'));
    });
  }

  var CSS = '#whui{position:fixed;right:16px;bottom:16px;z-index:2147483000;display:flex;flex-direction:column;gap:10px;width:min(400px,calc(100vw - 32px))}' +
    '.whui{font:14px/1.5 Sarabun,"Segoe UI",Tahoma,sans-serif;background:#fff;color:#0b1b3a;border:1px solid #dce2ec;border-left:5px solid #b91c1c;border-radius:12px;padding:12px 14px;box-shadow:0 12px 32px rgba(11,27,58,.25)}' +
    '.whui.inline{box-shadow:none;margin-bottom:14px}' +
    '.whui.warning{border-left-color:#b45309}.whui.info{border-left-color:#1f4fd8}.whui b{display:block;font-size:15px}' +
    '.whui p{margin:4px 0 0;overflow-wrap:anywhere}.whui p span{color:#5a6784}.whui details{margin-top:6px;font-size:12.5px;color:#5a6784}' +
    '.whui pre{white-space:pre-wrap;overflow-wrap:anywhere;max-height:160px;overflow:auto;margin:6px 0 0;font:12px/1.5 Consolas,monospace}' +
    '.whui .r{display:flex;gap:8px;margin-top:10px}.whui button{font:inherit;font-size:13px;color:#0b1b3a;background:#ebeff6;border:1px solid #dce2ec;border-radius:8px;padding:5px 12px;cursor:pointer}' +
    '.whui button:hover{border-color:#2f6fea}.whui button:focus-visible{outline:2px solid #1f4fd8;outline-offset:2px}@media print{#whui{display:none}}';

  function el(tag, cls, value) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (value != null) e.textContent = value;
    return e;
  }

  /* Every problem shown to the person also goes to the RentDesk's "ตรวจระบบ" page. */
  var sent = {};
  function send(e) {
    try {
      var key = JSON.stringify(e), now = Date.now();
      if (e.level !== 'info' && now - (sent[key] || 0) < 5000) return; /* the same card drawn again */
      sent[key] = now;
      if (api.toHub) api.toHub(e);
      else if (root.WORKHUB) root.WORKHUB.call('/api/events', e).catch(function () {});
      else if (root.parent && root.parent !== root) root.parent.postMessage({ t: 'event', event: e }, '*');
    } catch (x) { /* the card itself still shows */ }
  }
  /* A problem that the program shows in its own way. */
  function log(err, opts) {
    var x = explain(err), o = opts || {};
    send({ app: o.app, action: o.action, level: x.level, title: x.title, cause: x.cause, fix: x.fix, detail: x.detail });
  }
  /* A finished change, for the history. */
  function note(app, title, detail) { send({ app: app, level: 'info', title: title, detail: detail || '' }); }

  function card(err, opts) {
    if (!document.getElementById('whui-css')) {
      var st = el('style', '', CSS); st.id = 'whui-css'; document.head.appendChild(st);
    }
    var x = explain(err), full = report(err, opts), c = el('div', 'whui ' + x.level);
    log(err, opts);
    c.setAttribute('role', 'alert');
    c.appendChild(el('b', '', x.title));
    [['สาเหตุ: ', x.cause], ['วิธีแก้: ', x.fix]].forEach(function (row) {
      var p = el('p'); p.appendChild(el('span', '', row[0])); p.appendChild(document.createTextNode(row[1])); c.appendChild(p);
    });
    var d = el('details'); d.appendChild(el('summary', '', 'รายละเอียดทางเทคนิค')); d.appendChild(el('pre', '', full)); c.appendChild(d);
    var r = el('div', 'r'), b = el('button', '', 'คัดลอกรายละเอียด'); b.type = 'button';
    b.onclick = function () { copy(full).then(function () { b.textContent = 'คัดลอกแล้ว'; }, function () { d.open = true; b.textContent = 'คัดลอกไม่ได้ เลือกข้อความด้านบนแทน'; }); };
    r.appendChild(b); c.appendChild(r);
    return c;
  }

  function error(err, opts) {
    var box = document.getElementById('whui');
    if (!box) { box = el('div'); box.id = 'whui'; document.body.appendChild(box); }
    var key = text(err);
    [].slice.call(box.children).forEach(function (old) { if (old._key === key) old.remove(); });
    while (box.children.length >= 3) box.firstChild.remove();
    var c = card(err, opts), x = el('button', '', 'ปิด'); c._key = key; x.type = 'button';
    x.onclick = function () { c.remove(); };
    c.lastChild.appendChild(x); box.appendChild(c);
    return c;
  }

  /* ---------- drawn icons, in place of emoji. One hand: 24 grid, round 1.7 line, soft fill (.s), gold detail (.a) ----------
   * WorkHubUI.icon('search') gives the markup; <i data-ic="search"></i> in a page is filled in when it loads. */
  var ICONS = {
    menu: '<path d="M4 6.8h16M4 17.2h16"/><path class="a" d="M4 12h10"/>',
    search: '<circle class="s" cx="10.6" cy="10.6" r="6.3"/><circle cx="10.6" cy="10.6" r="6.3"/><path d="m15.4 15.4 4.9 4.9"/><path class="a" d="M7.4 10.4a3.2 3.2 0 0 1 3-3"/>',
    edit: '<path class="s" d="m5 15.6-1 4.4 4.4-1L19.2 8.2l-3.4-3.4z"/><path d="m5 15.6-1 4.4 4.4-1L19.2 8.2a2.4 2.4 0 0 0-3.4-3.4z"/><path class="a" d="m13.6 7 3.4 3.4"/>',
    star: '<path d="m12 3.8 2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z"/>',
    starred: '<path class="f" d="m12 3.8 2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z"/>',
    home: '<path class="s" d="M5.5 10.5V20h13v-9.5L12 4.6z"/><path d="M3.6 11.800 12 4.200l8.400 7.600M5.800 10.200V20h12.400v-9.800"/><path class="a" d="M9.900 20v-4a2.100 2.100 0 0 1 4.200 0v4"/>',
    reload: '<path d="M19.6 12a7.6 7.6 0 1 1-2.3-5.4"/><path class="a" d="M19.8 3.6v4.2h-4.2"/>',
    external: '<path d="M18.4 13.6v4.6a1.8 1.8 0 0 1-1.8 1.8H5.8A1.8 1.8 0 0 1 4 18.2V7.4a1.8 1.8 0 0 1 1.8-1.8h4.6"/><path class="a" d="M14.2 4H20v5.8M19.6 4.4l-8 8"/>',
    grip: '<g class="f"><circle cx="9" cy="6" r="1.5"/><circle cx="15" cy="6" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="18" r="1.5"/><circle cx="15" cy="18" r="1.5"/></g>',
    up: '<path d="M12 19V5.4M6.4 11 12 5.2l5.6 5.8"/>',
    down: '<path d="M12 5v13.6M6.4 13l5.6 5.8 5.6-5.8"/>',
    back: '<path d="M19 12H5.4M11 6.4 5.2 12l5.8 5.6"/>',
    chevron: '<path d="m6.4 9.4 5.6 5.4 5.6-5.4"/>',
    check: '<path d="m5 12.8 4.6 4.6L19.2 7"/>',
    close: '<path d="m6.6 6.6 10.8 10.8M17.4 6.6 6.6 17.4"/>',
    alert: '<path class="s" d="M12 4.2 21 19.6H3z"/><path d="M10.7 5.1 3.5 17.6a1.5 1.5 0 0 0 1.3 2.2h14.4a1.5 1.5 0 0 0 1.3-2.2L13.3 5.1a1.5 1.5 0 0 0-2.6 0z"/><path class="a" d="M12 10v4M12 16.8v.1"/>',
    calendar: '<path class="s" d="M4 9.6h16v8.6a1.8 1.8 0 0 1-1.8 1.8H5.8A1.8 1.8 0 0 1 4 18.2z"/><rect x="4" y="5.4" width="16" height="14.6" rx="2"/><path d="M4 10h16M8.4 3.4v3.8M15.6 3.4v3.8"/><path class="a" d="m9.2 14.8 2 1.9 3.6-3.7"/>',
    bill: '<path class="s" d="M6 3.8h12v16.4l-2.4-1.5-2.4 1.5-2.4-1.5-2.4 1.5L6 18.7z"/><path d="M6 5.2a1.4 1.4 0 0 1 1.4-1.4h9.2A1.4 1.4 0 0 1 18 5.2v15l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4-2 1.4z"/><path d="M9.2 8.2h5.6"/><path class="a" d="M9.2 11.4h5.6M12.6 14.6h2.2"/>',
    phone: '<rect class="s" x="6.6" y="3.2" width="10.8" height="17.6" rx="2.4"/><rect x="6.6" y="3.2" width="10.8" height="17.6" rx="2.4"/><path class="a" d="M10.4 17.8h3.2"/><path d="M10.9 6h2.2"/>',
    wait: '<path class="s" d="M7 4h10c0 4-3.4 5.4-3.4 8S17 16 17 20H7c0-4 3.4-5.4 3.4-8S7 8 7 4z"/><path d="M6 3.8h12M6 20.2h12M7.2 4c0 4.200 3.300 5.400 3.300 8S7.200 15.800 7.200 20M16.800 4c0 4.200-3.300 5.400-3.300 8s3.300 3.800 3.300 8"/><path class="a" d="M10 18.200h4"/>',
    /* the two themes: stars for the night, a sun and a small bird for the morning */
    night: '<g class="f"><path class="t1" d="M10.200 4.200c.7 4.900 2 6.300 6.900 7-4.900.7-6.200 2.100-6.900 7-.7-4.900-2-6.300-6.900-7 4.900-.7 6.200-2.100 6.900-7z"/><path class="t2" d="M18.200 2.600c.3 2 .9 2.600 2.900 2.900-2 .3-2.600.9-2.900 2.900-.3-2-.9-2.600-2.900-2.900 2-.3 2.600-.9 2.900-2.900z"/><path class="t3" d="M18 15.400c.3 1.800.8 2.300 2.600 2.600-1.800.3-2.300.8-2.600 2.600-.3-1.800-.8-2.300-2.600-2.600 1.800-.3 2.300-.8 2.600-2.600z"/></g>',
    morning: '<circle class="su f" cx="7.600" cy="8.600" r="3.700"/><path class="ry" d="M7.600 2.900V1.800M3.500 4.500l-.8-.8M11.700 4.500l.8-.8M1.900 8.600H.8M3.500 12.700l-.8.8"/><path d="M3 20.600h18.500"/><g class="bdg"><path class="f" d="M22.900 11.300l-1.900-.7a2.900 2.900 0 0 0-5.600.300c-.300 1.800-1.700 2.700-3.300 3.500-1.600.8-2.900 1.500-4.300 3.500l3.300-.500c1.100 1.100 2.500 1.700 4.200 1.700 3.400 0 5.700-2.500 5.700-5.800 0-.300 0-.600-.1-.800z"/><path d="M14.300 19v1.400M16.600 18.900v1.500"/></g>'
  };
  var ICSS = '.wi{width:1.2em;height:1.2em;flex:none;display:inline-block;vertical-align:-.24em;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round;overflow:visible}' +
    '.wi .s{fill:currentColor;fill-opacity:.15;stroke:none}.wi .f{fill:currentColor;stroke:none}.wi .a{stroke:var(--wi-gold,#c98a1b)}[data-theme=dark] .wi .a{stroke:var(--wi-gold,#ffc04d)}[data-ic]{display:contents}';
  function icon(name, cls) {
    return ICONS[name] ? '<svg class="wi wi-' + name + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + ICONS[name] + '</svg>' : '';
  }
  function fillIcons() {
    [].slice.call(document.querySelectorAll('[data-ic]')).forEach(function (i) { if (!i.firstChild) i.innerHTML = icon(i.getAttribute('data-ic')); });
  }
  if (typeof document !== 'undefined' && document.head) {
    var is = el('style', '', ICSS); is.id = 'wi-css'; document.head.insertBefore(is, document.head.firstChild);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fillIcons); else fillIcons();
  }

  var api = { icon: icon, explain: explain, report: report, card: card, error: error, log: log, note: note, toHub: null };
  root.WorkHubUI = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = root.WorkHubUI;
})(typeof window !== 'undefined' ? window : globalThis);
