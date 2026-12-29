// On the computer CheckDesk gets its Sheets from RentDesk (window.WORKHUB). Here the phone page that holds
// this frame plays that part. The sign-in stays in that page: this frame never sees a token.
(() => {
  'use strict';
  let host = null;
  try {
    if (window.parent !== window && window.parent.location.origin === window.location.origin) host = window.parent.RD_BRIDGE || null;
  } catch (e) { host = null; }
  if (!host) {
    window.WORKHUB = { call: () => Promise.reject({ code: 'forbidden', message: 'เปิดจากหน้า RentDesk' }), settings: () => {} };
    window.location.replace('../');
    return;
  }
  // Text in, text out, so CheckDesk only ever handles objects made in its own page.
  window.WORKHUB = Object.freeze({
    call: async (path, body) => {
      try { return JSON.parse(await host.call(path, JSON.stringify(body === undefined ? null : body))); }
      catch (e) { throw { code: (e && e.code) || 'upstream_error', message: String((e && e.message) || 'ทำรายการไม่สำเร็จ') }; }
    },
    settings: () => host.settings()
  });
})();
