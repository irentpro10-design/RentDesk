/* Reads a serial number from the camera or a photo, on the phone itself: no picture is sent anywhere.
   The rules are the ones BillDesk uses on the computer (apps/invoicemaker/app/phonebatch/serials.py). */
(() => {
  'use strict';

  // Apple serials never contain the letters O or I; cameras and people type them for 0 and 1.
  const norm = v => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/O/g, '0').replace(/I/g, '1');

  const WORDS = ['ALPINE', 'BEIGE', 'BLACK', 'BLUE', 'BLUSH', 'BRONZE', 'CLOUD', 'CORAL', 'COSMIC', 'CREAM', 'DEEP', 'DESERT', 'GOLD',
    'GRAPHITE', 'GRAY', 'GREEN', 'GREY', 'JET', 'LAVENDER', 'LIGHT', 'MATTE', 'MIDNIGHT', 'MINT', 'MIST', 'NATURAL', 'ORANGE', 'PACIFIC',
    'PINK', 'PRODUCT', 'PURPLE', 'RED', 'ROSE', 'SAGE', 'SIERRA', 'SILVER', 'SKY', 'SOFT', 'SPACE', 'STARLIGHT', 'TEAL', 'TITANIUM',
    'ULTRAMARINE', 'WHITE', 'YELLOW', 'BATTERY', 'BLUETOOTH', 'CAPACITY', 'CARRIER', 'CONDITION', 'MODEL', 'NAME', 'NUMBER',
    'ORIGINAL', 'SERIAL', 'STORAGE', 'UNLOCKED', 'VERSION', 'MAX', 'MINI', 'PLUS', 'PRO', 'ULTRA'];
  const NOT_SERIAL = new RegExp('^(?:IPH0NE\\d{0,2}E?|IPAD|1PH0NE\\d{0,2}E?|1PAD|(?:64|128|256|512)GB|[12]TB|'
    + WORDS.map(norm).sort((a, b) => b.length - a.length).join('|') + ')+$');

  // The digit and letter tests use the text as read: norm() would give words such as "Ultramarine" a digit.
  function looksLike(raw) {
    const t = String(raw).toUpperCase().replace(/[^A-Z0-9]/g, '');
    return t.length >= 8 && t.length <= 14 && !NOT_SERIAL.test(norm(t)) && /\d/.test(t) && /[A-Z]/.test(t);
  }

  // Serial-like words in free text. The word after a "Serial" label comes first.
  function candidates(text) {
    const out = [];
    const add = raw => { if (looksLike(raw)) { const s = norm(raw); if (!out.includes(s)) out.push(s); } };
    const labelled = /ser[il1|]a[l1|](?:\s*(?:number|no\.?))?\s*[:#.]?\s*([A-Za-z0-9]{8,14})/gi;
    for (const m of String(text).matchAll(labelled)) add(m[1]);
    for (const m of String(text).matchAll(/(?<![A-Za-z0-9/:])[A-Za-z0-9]{8,14}(?![A-Za-z0-9/:])/g)) add(m[0]);
    return out.slice(0, 8);
  }

  async function picture(file) {
    if (!file || !/^image\//.test(file.type) || file.size > 25 * 1024 * 1024) throw new Error('เลือกไฟล์รูปภาพ ขนาดไม่เกิน 25 MB');
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } catch (e) { throw new Error('เปิดรูปนี้ไม่ได้'); }
    finally { URL.revokeObjectURL(url); }
  }

  // A copy of the photo no longer than "max" pixels. Drawing it again also drops the location and camera data.
  function draw(img, max) {
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c;
  }

  let reader = null; // the text reader is large, so it is loaded the first time it is needed
  let progress = () => {};
  function textReader() {
    if (!reader) {
      reader = (async () => {
        await new Promise((ok, bad) => {
          const s = document.createElement('script');
          s.src = 'vendor/tesseract.min.js';
          s.onload = ok;
          s.onerror = () => { s.remove(); bad(new Error('โหลดตัวอ่านตัวอักษรไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วลองใหม่')); };
          document.head.append(s);
        });
        const at = path => new URL(path, document.baseURI).href;
        return window.Tesseract.createWorker('eng', 1, { workerPath: at('vendor/worker.min.js'), corePath: at('vendor/core'), langPath: at('vendor/lang'),
          workerBlobURL: false, gzip: true, logger: m => { if (m.status === 'recognizing text') progress(m.progress); } });
      })();
      reader.catch(() => { reader = null; });
    }
    return reader;
  }

  async function barcodes(canvas) {
    if (!('BarcodeDetector' in window)) return [];
    try {
      const found = await new window.BarcodeDetector().detect(canvas);
      const out = [];
      for (const b of found) {
        const v = String(b.rawValue || '').trim();
        // Apple box labels put an "S" in front of the serial number inside the barcode
        const t = /^S[A-Za-z0-9]{10}$|^S[A-Za-z0-9]{12}$/.test(v) ? v.slice(1) : v;
        if (looksLike(t) && !out.includes(norm(t))) out.push(norm(t));
      }
      return out;
    } catch (e) { return []; }
  }

  async function read(file, onProgress) {
    const img = await picture(file);
    const canvas = draw(img, 2200);
    const fromBars = await barcodes(canvas);
    if (fromBars.length) return fromBars;
    progress = onProgress || (() => {});
    const worker = await textReader();
    const { data } = await worker.recognize(canvas);
    return candidates(data.text);
  }

  // Characters the reader mixes up. Used only to find the stock serial that a reading most likely is.
  const loose = v => norm(v).replace(/[DQ]/g, '0').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2').replace(/G/g, '6').replace(/A/g, '4');

  // The stock serial a reading stands for: exact, or the only one that differs by look-alikes or by one character.
  function match(read, serials) {
    const all = serials.map(sn => [sn, norm(sn)]).filter(x => x[1]);
    const exact = all.find(x => x[1] === norm(read));
    if (exact) return { sn: exact[0], exact: true };
    const want = loose(read);
    const alike = all.filter(x => loose(x[1]) === want);
    const oneOff = (a, k) => { // one character wrong, one extra or one missing
      if (a.length === k.length) return [...k].filter((c, i) => c !== a[i]).length === 1;
      const [long, short] = a.length > k.length ? [a, k] : [k, a];
      return long.length - short.length === 1 && [...long].some((c, i) => long.slice(0, i) + long.slice(i + 1) === short);
    };
    const near = alike.length ? alike : want.length < 10 ? [] : all.filter(x => oneOff(want, loose(x[1])));
    return near.length === 1 ? { sn: near[0][0], exact: false } : null;
  }

  // What is inside the guide box of the live view (a 4:3 window onto the camera, box 90% x 30%), in grey.
  function frame(video) {
    const w = video.videoWidth, h = video.videoHeight;
    if (!w || !h) return null;
    const visW = Math.min(w, h * 4 / 3), visH = Math.min(h, w * 3 / 4);
    const sw = visW * 0.9, sh = visH * 0.3;
    const c = document.createElement('canvas');
    c.width = 1400;
    c.height = Math.max(1, Math.round(1400 * sh / sw));
    const g = c.getContext('2d');
    g.filter = 'grayscale(1) contrast(1.3)';
    g.drawImage(video, (w - sw) / 2, (h - sh) / 2, sw, sh, 0, 0, c.width, c.height);
    return c;
  }

  async function readFrame(video) {
    const canvas = frame(video);
    if (!canvas) return [];
    const fromBars = await barcodes(canvas);
    if (fromBars.length) return fromBars;
    progress = () => {};
    const worker = await textReader();
    const { data } = await worker.recognize(canvas);
    return candidates(data.text);
  }

  // A JPEG small enough to store, as base64 without the "data:" part.
  async function shrink(file) {
    const img = await picture(file);
    for (let max = 1280, quality = 0.75; max >= 480; max = Math.round(max * 0.85), quality -= 0.05) {
      const out = draw(img, max).toDataURL('image/jpeg', quality).split(',')[1] || '';
      if (out.startsWith('/9j/') && out.length <= 390000) return out;
    }
    throw new Error('ย่อรูปนี้ให้เล็กพอไม่ได้');
  }

  window.RD_SCAN = Object.freeze({ norm, candidates, match, read, readFrame, shrink });
})();
